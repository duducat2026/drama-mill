/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 目标语音：顺序合成、条件回写、成功字符记账，迟到结果不覆盖人工编辑。 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { logTaskError } from '../utils/task-logger.js'
import { getActiveConfig } from './ai.js'
import { recordTtsUsage } from './cost.js'
import { createNonMediaTask, finishNonMediaTask, resolveNonMediaResumeConfig, withNonMediaTaskLock } from './nonmedia-task.js'
import { OverseasError } from './overseas-errors.js'
import { hashSourceSubtitle } from './translate-source.js'
import { requireLanguage, translationScopeCondition, type TranslationScope } from './translate-crud.js'
import { synthesizeLine, loadVoiceRow } from './tts-line.js'
import { hashTranslationText } from './translate-protocol.js'

export interface StartTranslationDubInput {
  target_lang?: unknown
  voice_id?: unknown
  translation_ids?: unknown
}

export async function startTranslationDub(scope: TranslationScope, input: StartTranslationDubInput) {
  const targetLang = requireLanguage(input.target_lang)
  const voiceId = typeof input.voice_id === 'string' ? input.voice_id.trim() : ''
  if (!voiceId) throw new OverseasError('VOICE_NOT_FOUND', '请选择目标语音音色', 400)
  await loadVoiceRow(voiceId, scope.userId, scope.workspaceId, scope.workspaceType)
  const config = await getActiveConfig('tts', scope.userId, scope.workspaceId)
  if (!config) throw new Error('未启用 TTS 服务，请先到设置页添加语音合成配置')
  const requestedIds = Array.isArray(input.translation_ids)
    ? [...new Set(input.translation_ids.map(Number).filter((id) => Number.isInteger(id) && id > 0))]
    : null

  const locked = await withNonMediaTaskLock<number | null>(
    scope.episodeId, scope.userId, 'tts',
    (params) => params.targetLang === targetLang,
    async (tx) => {
      const conditions = [
        translationScopeCondition(scope),
        eq(schema.subtitleTranslations.episodeId, scope.episodeId),
        eq(schema.subtitleTranslations.targetLang, targetLang),
        eq(schema.subtitleTranslations.status, 'completed'),
        isNull(schema.subtitleTranslations.deletedAt),
      ]
      if (requestedIds) conditions.push(inArray(schema.subtitleTranslations.id, requestedIds))
      const translations = await tx.select().from(schema.subtitleTranslations).where(and(...conditions)).orderBy(asc(schema.subtitleTranslations.id))
      if (requestedIds && translations.length !== requestedIds.length) {
        throw new OverseasError('TRANSLATION_INCOMPLETE', '所选译文不存在或尚未完成')
      }
      if (!translations.length) return null
      const sources = await tx.select().from(schema.subtitles).where(and(
        eq(schema.subtitles.episodeId, scope.episodeId),
        inArray(schema.subtitles.id, translations.map((row) => row.sourceSubtitleId)),
        isNull(schema.subtitles.deletedAt),
      ))
      const sourceById = new Map(sources.map((row) => [row.id, row]))
      for (const row of translations) {
        const source = sourceById.get(row.sourceSubtitleId)
        if (!source || row.status === 'stale' || row.sourceHash !== hashSourceSubtitle(source)
          || row.sourceText !== source.text || !row.text?.trim()) {
          throw new OverseasError('TRANSLATION_STALE')
        }
      }
      const textHashes: Record<string, string> = {}
      const expectedUpdatedAt: Record<string, string> = {}
      for (const row of translations) {
        textHashes[row.id] = hashTranslationText(row.text!)
        expectedUpdatedAt[row.id] = row.updatedAt
      }
      const translationIds = translations.map((row) => row.id)
      const estimatedChars = translations.reduce((sum, row) => sum + [...(row.text || '')].length, 0)
      const taskId = await createNonMediaTask({
        type: 'tts', userId: scope.userId, workspaceId: scope.workspaceId ?? undefined,
        dramaId: scope.dramaId, episodeId: scope.episodeId,
        provider: config.provider, model: config.model,
        params: { translationIds, voiceId, targetLang, textHashes, expectedUpdatedAt, estimatedChars, configId: config.configId },
      }, tx)
      // updatedAt 是人工编辑乐观锁版本，任务状态切换不得刷新。
      await tx.update(schema.subtitleTranslations).set({
        voiceId, audioTaskId: taskId, audioStatus: 'running', audioError: null,
      }).where(and(translationScopeCondition(scope), inArray(schema.subtitleTranslations.id, translationIds)))
      return taskId
    },
  )
  if (locked.existing) return { started: false, task_id: locked.existing.id, status: locked.existing.status }
  if (!locked.value) return { started: false, task_id: null, skipped: true }
  void runTranslationDubTask(locked.value, scope.userId).catch((err) => {
    logTaskError('TranslateTtsTask', 'run-failed', { taskId: locked.value, error: (err as Error).message })
    return finishNonMediaTask(locked.value!, 'failed', (err as Error).message)
  })
  return { started: true, task_id: locked.value }
}

export async function runTranslationDubTask(taskId: number, userId: number) {
  const [task] = await db.select().from(schema.sysTask).where(and(
    eq(schema.sysTask.id, taskId), eq(schema.sysTask.userId, userId), eq(schema.sysTask.type, 'tts'),
  )).limit(1)
  if (!task || task.status !== 'processing') return
  try {
    const params = JSON.parse(task.params || '{}')
    const resumed = await resolveNonMediaResumeConfig('tts', task, params, userId)
    if (!resumed) throw new Error('TTS 模型配置不可用')
    const config = resumed.config
    const scope: TranslationScope = {
      userId, workspaceId: task.workspaceId, workspaceType: resumed.attribution.workspaceType,
      dramaId: task.dramaId!, episodeId: task.episodeId!,
    }
    const rows = await db.select().from(schema.subtitleTranslations).where(and(
      translationScopeCondition(scope),
      eq(schema.subtitleTranslations.episodeId, task.episodeId!),
      eq(schema.subtitleTranslations.audioTaskId, taskId),
    )).orderBy(asc(schema.subtitleTranslations.id))
    const sources = await db.select().from(schema.subtitles).where(and(
      eq(schema.subtitles.episodeId, task.episodeId!),
      inArray(schema.subtitles.id, rows.map((row) => row.sourceSubtitleId)),
      isNull(schema.subtitles.deletedAt),
    ))
    const sourceById = new Map(sources.map((row) => [row.id, row]))
    let completed = 0
    let failed = 0
    let stale = 0
    let billedChars = 0
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index]
      const source = sourceById.get(row.sourceSubtitleId)
      const text = row.text || ''
      const expectedTextHash = params.textHashes?.[row.id]
      const expectedUpdatedAt = params.expectedUpdatedAt?.[row.id]
      if (!source || row.status !== 'completed' || row.sourceHash !== hashSourceSubtitle(source)
        || row.sourceText !== source.text || !text || hashTranslationText(text) !== expectedTextHash
        || row.updatedAt !== expectedUpdatedAt || row.voiceId !== params.voiceId || row.audioStatus !== 'running') {
        stale++
        continue
      }
      try {
        const { result } = await synthesizeLine({
          speaker: source.speaker || '旁白',
          speakerKind: source.speakerKind === 'narrator' ? 'narrator' : 'role',
          text,
          shotIndex: 0,
        }, index + 1, config, params.voiceId, task.dramaId!, userId, task.episodeId!, { allowOverQuota: true },
        resumed.attribution.workspaceId, resumed.attribution.workspaceType)
        if (!result.audioPath || !result.durationMs) throw new Error('目标语音文件或时长不可用')
        billedChars += result.chars
        await recordTtsUsage(config.provider, config.model, result.chars, {
          userId, workspaceId: resumed.attribution.workspaceId ?? undefined, dramaId: task.dramaId, episodeId: task.episodeId,
          configId: config.configId, detail: `translate-tts-task:${taskId}`,
        })
        const updated = await db.update(schema.subtitleTranslations).set({
          audioPath: result.audioPath,
          audioDurationMs: result.durationMs,
          audioText: text,
          audioStatus: 'completed',
          audioError: null,
          provider: config.provider,
          model: config.model,
          configId: config.configId,
          updatedAt: now(),
        }).where(and(
          eq(schema.subtitleTranslations.id, row.id),
          eq(schema.subtitleTranslations.audioTaskId, taskId),
          eq(schema.subtitleTranslations.voiceId, params.voiceId),
          eq(schema.subtitleTranslations.audioStatus, 'running'),
          eq(schema.subtitleTranslations.text, text),
          eq(schema.subtitleTranslations.updatedAt, expectedUpdatedAt),
        ))
        if (updated[0].affectedRows) completed++
        else stale++
      } catch (err) {
        failed++
        await db.update(schema.subtitleTranslations).set({
          audioStatus: 'failed', audioError: (err as Error).message.slice(0, 300), updatedAt: now(),
        }).where(and(
          eq(schema.subtitleTranslations.id, row.id), eq(schema.subtitleTranslations.audioTaskId, taskId),
          eq(schema.subtitleTranslations.audioStatus, 'running'), eq(schema.subtitleTranslations.updatedAt, expectedUpdatedAt),
        ))
      }
    }
    await finishNonMediaTask(taskId, 'completed', failed ? `${failed} 行配音失败` : null)
    if (!rows.length) await finishNonMediaTask(taskId, 'completed', null)
    void billedChars
  } catch (err) {
    await finishNonMediaTask(taskId, 'failed', (err as Error).message)
  }
}
