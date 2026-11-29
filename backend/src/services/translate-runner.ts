/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 翻译批次：严格 JSON、最多 20 行/批、失败行不拖垮整任务。 */
import { Agent } from '@mastra/core/agent'
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { createTextModel } from '../agents/index.js'
import { db, getInsertId, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { withTextSlot } from '../utils/rate-config.js'
import { logTaskError } from '../utils/task-logger.js'
import { getActiveConfig, getConfigById } from './ai.js'
import { recordTextUsageFromResult } from './cost.js'
import { createNonMediaTask, finishNonMediaTask, resolveNonMediaResumeConfig, withNonMediaTaskLock } from './nonmedia-task.js'
import { OverseasError } from './overseas-errors.js'
import { LANGUAGE_NAMES, parseTranslationPayload } from './translate-protocol.js'
import { hashSourceSubtitle } from './translate-source.js'
import { requireLanguage, translationScopeCondition, type TranslationScope } from './translate-crud.js'
import { parseLanguageCode, type LanguageCode, type SubtitleTranslationRow } from './translate-types.js'
import { estimateOutputTokens } from '../utils/workspace-usage-math.js'

const MAX_BATCH_SIZE = 20

export interface StartTranslationInput {
  source_lang?: unknown
  target_lang?: unknown
  config_id?: unknown
  overwrite?: unknown
  batch_size?: unknown
  translation_ids?: unknown
}

export async function startEpisodeTranslation(scope: TranslationScope, input: StartTranslationInput) {
  const sourceLang = parseLanguageCode(input.source_lang || 'zh') || 'zh'
  const targetLang = requireLanguage(input.target_lang)
  if (sourceLang === targetLang) throw new OverseasError('SAME_LANGUAGE')
  const configId = Number(input.config_id) || null
  const config = configId ? await getConfigById(configId, scope.userId, scope.workspaceId) : await getActiveConfig('text', scope.userId, scope.workspaceId)
  if (!config) throw new Error('未启用文本模型，请先在设置页添加并启用 AI 服务')
  const overwrite = input.overwrite === true
  const batchSize = Math.min(MAX_BATCH_SIZE, Math.max(1, Number(input.batch_size) || MAX_BATCH_SIZE))

  const locked = await withNonMediaTaskLock<number | null>(
    scope.episodeId, scope.userId, 'translate',
    (params) => params.targetLang === targetLang,
    async (tx) => {
      const sources = await tx.select().from(schema.subtitles).where(and(
        eq(schema.subtitles.episodeId, scope.episodeId),
        isNull(schema.subtitles.deletedAt),
      )).orderBy(asc(schema.subtitles.id))
      if (!sources.length || sources.some((row) => row.status !== 'completed')) {
        throw new OverseasError('SOURCE_SUBTITLES_NOT_READY')
      }
      const existingRows = await tx.select().from(schema.subtitleTranslations).where(and(
        translationScopeCondition(scope),
        eq(schema.subtitleTranslations.episodeId, scope.episodeId),
        eq(schema.subtitleTranslations.targetLang, targetLang),
        inArray(schema.subtitleTranslations.sourceSubtitleId, sources.map((row) => row.id)),
      ))
      const existingBySource = new Map(existingRows.map((row) => [row.sourceSubtitleId, row]))
      const requestedIds = Array.isArray(input.translation_ids)
        ? [...new Set(input.translation_ids.map(Number).filter((id) => Number.isInteger(id) && id > 0))]
        : null
      const selectedRows = requestedIds ? existingRows.filter((row) => requestedIds.includes(row.id)) : null
      if (requestedIds && selectedRows?.length !== requestedIds.length) {
        throw new OverseasError('TRANSLATION_INCOMPLETE', '所选译文不存在')
      }
      const selectedSourceIds = new Set(selectedRows?.map((row) => row.sourceSubtitleId) || [])
      const selectedSources = requestedIds ? sources.filter((source) => selectedSourceIds.has(source.id)) : sources
      const candidates = selectedSources.filter((source) => {
        const row = existingBySource.get(source.id)
        const unchanged = row?.sourceHash === hashSourceSubtitle(source) && row.sourceText === source.text
        return !row || !unchanged || row.status !== 'completed' || overwrite
      })
      if (!candidates.length) return null

      const translationIds: number[] = []
      const sourceHashes: Record<string, string> = {}
      for (const source of candidates) {
        const sourceHash = hashSourceSubtitle(source)
        sourceHashes[source.id] = sourceHash
        const existing = existingBySource.get(source.id)
        if (existing) {
          await tx.update(schema.subtitleTranslations).set({
            sourceLang, sourceText: source.text, sourceHash, text: null,
            status: 'pending', translationSource: null, error: null,
            audioStatus: 'stale', audioError: '译文已重新生成，请重新配音',
            deletedAt: null, updatedAt: now(),
          }).where(eq(schema.subtitleTranslations.id, existing.id))
          translationIds.push(existing.id)
        } else {
          const inserted = await tx.insert(schema.subtitleTranslations).values({
            userId: scope.userId, workspaceId: scope.workspaceId ?? null,
            dramaId: scope.dramaId, episodeId: scope.episodeId,
            sourceSubtitleId: source.id, sourceLang, targetLang,
            sourceText: source.text, sourceHash, status: 'pending',
            audioStatus: 'stale', audioError: '等待译文完成后配音',
            createdAt: now(), updatedAt: now(),
          })
          translationIds.push(getInsertId(inserted))
        }
      }
      const estimatedInputTokens = candidates.reduce((sum, row) => sum + [...row.text].length, 0)
      const estimatedOutputTokens = estimateOutputTokens(estimatedInputTokens)
      const taskId = await createNonMediaTask({
        type: 'translate', userId: scope.userId, workspaceId: scope.workspaceId ?? undefined,
        dramaId: scope.dramaId, episodeId: scope.episodeId,
        provider: config.provider, model: config.model,
        params: {
          sourceLang, targetLang, configId: config.configId, translationIds, sourceHashes, batchSize, overwrite,
          estimatedInputTokens, estimatedOutputTokens,
        },
      }, tx)
      await tx.update(schema.subtitleTranslations).set({ translateTaskId: taskId, updatedAt: now() })
        .where(and(translationScopeCondition(scope), inArray(schema.subtitleTranslations.id, translationIds)))
      return taskId
    },
  )
  if (locked.existing) return { started: false, task_id: locked.existing.id, status: locked.existing.status }
  if (!locked.value) return { started: false, task_id: null, skipped: true }
  void runTranslationTask(locked.value, scope.userId).catch((err) => {
    logTaskError('TranslateTask', 'run-failed', { taskId: locked.value, error: (err as Error).message })
    return finishNonMediaTask(locked.value!, 'failed', (err as Error).message)
  })
  return { started: true, task_id: locked.value }
}

async function translateBatch(
  taskId: number,
  scope: TranslationScope,
  rows: SubtitleTranslationRow[],
  config: NonNullable<Awaited<ReturnType<typeof getActiveConfig>>>,
  targetLang: LanguageCode,
  sourceLang: LanguageCode,
  workspaceId: number | null,
) {
  const sources = await db.select().from(schema.subtitles).where(and(
    eq(schema.subtitles.episodeId, scope.episodeId),
    inArray(schema.subtitles.id, rows.map((row) => row.sourceSubtitleId)),
    isNull(schema.subtitles.deletedAt),
  ))
  const sourceById = new Map(sources.map((row) => [row.id, row]))
  const valid = rows.filter((row) => {
    const source = sourceById.get(row.sourceSubtitleId)
    return source && source.status === 'completed' && row.sourceHash === hashSourceSubtitle(source) && row.sourceText === source.text
  })
  for (const row of rows.filter((item) => !valid.includes(item))) {
    await db.update(schema.subtitleTranslations).set({ status: 'stale', error: '源字幕已变更', updatedAt: now() })
      .where(and(eq(schema.subtitleTranslations.id, row.id), eq(schema.subtitleTranslations.translateTaskId, taskId)))
  }
  if (!valid.length) return { completed: 0, failed: 0, stale: rows.length }
  await db.update(schema.subtitleTranslations).set({ status: 'translating', error: null, updatedAt: now() })
    .where(and(translationScopeCondition(scope), inArray(schema.subtitleTranslations.id, valid.map((row) => row.id))))

  const model = createTextModel(config, config.model, 4096)
  const agent = new Agent({
    id: 'u5-subtitle-translator', name: 'u5-subtitle-translator', model,
    instructions: `你是短剧字幕本地化专家。把用户 JSON 数组中的每条 source_text 翻译成${LANGUAGE_NAMES[targetLang]}，保持人物关系、剧情因果、说话人口吻与原有换行；只输出严格 JSON 数组，每项为 {"id":数字,"text":"译文"}，不要解释、不要 Markdown。`,
  })
  const prompt = JSON.stringify(valid.map((row) => ({
    id: row.sourceSubtitleId,
    speaker: sourceById.get(row.sourceSubtitleId)?.speaker || '',
    source_text: row.sourceText,
  })))
  let lastError = '翻译失败'
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const result = await withTextSlot(() => agent.generate([{ role: 'user', content: prompt }], { maxSteps: 1 }))
      await recordTextUsageFromResult(result, { provider: config.provider, model: config.model }, {
        userId: scope.userId, workspaceId, dramaId: scope.dramaId, episodeId: scope.episodeId,
        configId: config.configId, detail: `translate-task:${taskId}`,
      })
      const translated = parseTranslationPayload(result.text || '', valid.map((row) => row.sourceSubtitleId))
      let completed = 0
      for (const row of valid) {
        const text = translated.get(row.sourceSubtitleId)!
        const updated = await db.update(schema.subtitleTranslations).set({
          text, status: 'completed', translationSource: 'agent', error: null,
          provider: config.provider, model: config.model, configId: config.configId,
          audioStatus: 'stale', audioError: '译文已更新，请重新配音', updatedAt: now(),
        }).where(and(
          eq(schema.subtitleTranslations.id, row.id), eq(schema.subtitleTranslations.translateTaskId, taskId),
          eq(schema.subtitleTranslations.status, 'translating'), eq(schema.subtitleTranslations.sourceHash, row.sourceHash),
          eq(schema.subtitleTranslations.sourceLang, sourceLang),
        ))
        if (updated[0].affectedRows) completed++
      }
      return { completed, failed: valid.length - completed, stale: rows.length - valid.length }
    } catch (err) {
      lastError = (err as Error).message || lastError
    }
  }
  await db.update(schema.subtitleTranslations).set({ status: 'failed', error: lastError.slice(0, 300), updatedAt: now() })
    .where(and(translationScopeCondition(scope), inArray(schema.subtitleTranslations.id, valid.map((row) => row.id)),
      eq(schema.subtitleTranslations.status, 'translating'), eq(schema.subtitleTranslations.translateTaskId, taskId)))
  return { completed: 0, failed: valid.length, stale: rows.length - valid.length }
}

export async function runTranslationTask(taskId: number, userId: number) {
  const [task] = await db.select().from(schema.sysTask).where(and(
    eq(schema.sysTask.id, taskId), eq(schema.sysTask.userId, userId), eq(schema.sysTask.type, 'translate'),
  )).limit(1)
  if (!task || task.status !== 'processing') return
  try {
    const params = JSON.parse(task.params || '{}')
    const resumed = await resolveNonMediaResumeConfig('text', task, params, userId)
    if (!resumed) throw new Error('文本模型配置不可用')
    const config = resumed.config
    const targetLang = requireLanguage(params.targetLang)
    const sourceLang = parseLanguageCode(params.sourceLang) || 'zh'
    const batchSize = Math.min(MAX_BATCH_SIZE, Math.max(1, Number(params.batchSize) || MAX_BATCH_SIZE))
    const scope: TranslationScope = {
      userId, workspaceId: task.workspaceId, workspaceType: resumed.attribution.workspaceType,
      dramaId: task.dramaId!, episodeId: task.episodeId!,
    }
    const rows = await db.select().from(schema.subtitleTranslations).where(and(
      translationScopeCondition(scope), eq(schema.subtitleTranslations.episodeId, task.episodeId!),
      eq(schema.subtitleTranslations.translateTaskId, taskId),
    )).orderBy(asc(schema.subtitleTranslations.id))
    const summary = { completed: 0, failed: 0, stale: 0 }
    for (let index = 0; index < rows.length; index += batchSize) {
      const result = await translateBatch(
        taskId, scope, rows.slice(index, index + batchSize), config, targetLang, sourceLang, resumed.attribution.workspaceId,
      )
      summary.completed += result.completed
      summary.failed += result.failed
      summary.stale += result.stale
    }
    await finishNonMediaTask(taskId, 'completed', summary.failed ? `${summary.failed} 行翻译失败` : null)
  } catch (err) {
    await finishNonMediaTask(taskId, 'failed', (err as Error).message)
  }
}
