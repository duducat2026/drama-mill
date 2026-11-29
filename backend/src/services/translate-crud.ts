/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 翻译 CRUD：源字幕与翻译行合并展示、人工编辑乐观锁、任务进度。 */
import { and, asc, eq, inArray, isNull, or } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { OverseasError } from './overseas-errors.js'
import { hashSourceSubtitle, invalidateTranslationAudio } from './translate-source.js'
import { isLanguageCode, type LanguageCode, type SubtitleTranslationRow } from './translate-types.js'

export interface TranslationScope {
  userId: number
  workspaceId?: number | null
  workspaceType?: 'personal' | 'team' | null
  dramaId: number
  episodeId: number
}

export function translationScopeCondition(scope: TranslationScope) {
  if (scope.workspaceId == null) return eq(schema.subtitleTranslations.userId, scope.userId)
  return scope.workspaceType === 'personal'
    ? and(
        eq(schema.subtitleTranslations.userId, scope.userId),
        or(isNull(schema.subtitleTranslations.workspaceId), eq(schema.subtitleTranslations.workspaceId, scope.workspaceId)),
      )!
    : eq(schema.subtitleTranslations.workspaceId, scope.workspaceId)
}

function taskScopeCondition(scope: TranslationScope) {
  if (scope.workspaceId == null) return eq(schema.sysTask.userId, scope.userId)
  return scope.workspaceType === 'personal'
    ? and(
        eq(schema.sysTask.userId, scope.userId),
        or(isNull(schema.sysTask.workspaceId), eq(schema.sysTask.workspaceId, scope.workspaceId)),
      )!
    : eq(schema.sysTask.workspaceId, scope.workspaceId)
}

export function translationDto(row: SubtitleTranslationRow) {
  return {
    id: row.id,
    source_subtitle_id: row.sourceSubtitleId,
    source_lang: row.sourceLang,
    target_lang: row.targetLang,
    source_text: row.sourceText,
    source_hash: row.sourceHash,
    text: row.text,
    status: row.status,
    translation_source: row.translationSource,
    error: row.error,
    voice_id: row.voiceId,
    audio_path: row.audioPath,
    audio_duration_ms: row.audioDurationMs,
    audio_text: row.audioText,
    audio_status: row.audioStatus,
    audio_error: row.audioError,
    translate_task_id: row.translateTaskId,
    audio_task_id: row.audioTaskId,
    updated_at: row.updatedAt,
  }
}

/** 列表以源字幕为骨架，未生成翻译行显示 pending，避免前端凑不齐整集。 */
export async function listEpisodeTranslations(scope: TranslationScope, targetLang: LanguageCode) {
  const [storyboards, sources, translations] = await Promise.all([
    db.select({ id: schema.storyboards.id }).from(schema.storyboards)
      .where(and(eq(schema.storyboards.episodeId, scope.episodeId), isNull(schema.storyboards.deletedAt)))
      .orderBy(asc(schema.storyboards.storyboardNumber)),
    db.select().from(schema.subtitles).where(and(
      eq(schema.subtitles.episodeId, scope.episodeId),
      eq(schema.subtitles.status, 'completed'),
      isNull(schema.subtitles.deletedAt),
    )).orderBy(asc(schema.subtitles.seq), asc(schema.subtitles.id)),
    db.select().from(schema.subtitleTranslations).where(and(
      translationScopeCondition(scope),
      eq(schema.subtitleTranslations.episodeId, scope.episodeId),
      eq(schema.subtitleTranslations.targetLang, targetLang),
      isNull(schema.subtitleTranslations.deletedAt),
    )),
  ])
  const order = new Map(storyboards.map((row, index) => [row.id, index]))
  sources.sort((a, b) =>
    (order.get(a.storyboardId) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.storyboardId) ?? Number.MAX_SAFE_INTEGER)
    || a.seq - b.seq || a.id - b.id)
  const bySource = new Map(translations.map((row) => [row.sourceSubtitleId, row]))
  return sources.map((source) => {
    const row = bySource.get(source.id)
    return {
      storyboard_id: source.storyboardId,
      seq: source.seq,
      speaker: source.speaker,
      speaker_kind: source.speakerKind,
      start_ms: source.startMs,
      end_ms: source.endMs,
      ...(row ? translationDto(row) : {
        id: null,
        source_subtitle_id: source.id,
        source_lang: 'zh',
        target_lang: targetLang,
        source_text: source.text,
        source_hash: hashSourceSubtitle(source),
        text: null,
        status: 'pending',
        translation_source: null,
        error: null,
        voice_id: null,
        audio_path: null,
        audio_duration_ms: null,
        audio_text: null,
        audio_status: 'pending',
        audio_error: null,
        translate_task_id: null,
        audio_task_id: null,
        updated_at: null,
      }),
    }
  })
}

async function ownedTranslation(scope: TranslationScope, translationId: number) {
  const [row] = await db.select().from(schema.subtitleTranslations).where(and(
    eq(schema.subtitleTranslations.id, translationId),
    translationScopeCondition(scope),
    eq(schema.subtitleTranslations.dramaId, scope.dramaId),
    eq(schema.subtitleTranslations.episodeId, scope.episodeId),
    isNull(schema.subtitleTranslations.deletedAt),
  )).limit(1)
  if (!row) throw new OverseasError('TASK_NOT_FOUND', '翻译行不存在', 404)
  return row
}

/** 人工编辑：源 hash 与更新时间必须同时匹配，迟到保存不能覆盖新结果。 */
export async function saveManualTranslation(
  scope: TranslationScope,
  translationId: number,
  input: { text?: unknown; expected_updated_at?: unknown; expected_source_hash?: unknown },
) {
  const text = typeof input.text === 'string' ? input.text.trim() : ''
  if (!text) throw new OverseasError('TRANSLATION_INCOMPLETE', '译文不能为空', 400)
  if (text.length > 20_000) throw new OverseasError('TRANSLATION_INCOMPLETE', '译文过长', 400)
  const row = await ownedTranslation(scope, translationId)
  const [source] = await db.select().from(schema.subtitles).where(and(
    eq(schema.subtitles.id, row.sourceSubtitleId),
    eq(schema.subtitles.episodeId, scope.episodeId),
    isNull(schema.subtitles.deletedAt),
  )).limit(1)
  const currentHash = source ? hashSourceSubtitle(source) : ''
  if (!source || row.sourceHash !== currentHash || input.expected_source_hash !== currentHash
    || input.expected_updated_at !== row.updatedAt || row.status === 'stale') {
    throw new OverseasError('TRANSLATION_STALE')
  }
  const ts = now()
  await db.update(schema.subtitleTranslations).set({
    text,
    status: 'completed',
    translationSource: 'manual',
    error: null,
    updatedAt: ts,
  }).where(and(
    eq(schema.subtitleTranslations.id, row.id),
    eq(schema.subtitleTranslations.updatedAt, row.updatedAt),
    eq(schema.subtitleTranslations.sourceHash, currentHash),
  ))
  if (text !== row.text) await invalidateTranslationAudio(row.id)
  return translationDto({ ...row, text, status: 'completed', translationSource: 'manual', updatedAt: ts })
}

export async function getNonMediaTask(scope: TranslationScope, taskId: number) {
  const [task] = await db.select().from(schema.sysTask).where(and(
    eq(schema.sysTask.id, taskId),
    taskScopeCondition(scope),
    eq(schema.sysTask.dramaId, scope.dramaId),
    eq(schema.sysTask.episodeId, scope.episodeId),
    inArray(schema.sysTask.type, ['translate', 'tts']),
  )).limit(1)
  if (!task) throw new OverseasError('TASK_NOT_FOUND', '任务不存在', 404)
  const taskColumn = task.type === 'translate' ? schema.subtitleTranslations.translateTaskId : schema.subtitleTranslations.audioTaskId
  const rows = await db.select({ status: schema.subtitleTranslations.status, audioStatus: schema.subtitleTranslations.audioStatus })
    .from(schema.subtitleTranslations).where(and(
      translationScopeCondition(scope),
      eq(schema.subtitleTranslations.episodeId, scope.episodeId),
      eq(taskColumn, taskId),
    ))
  return {
    id: task.id,
    type: task.type,
    status: task.status,
    error: task.errorMsg,
    created_at: task.createdAt,
    updated_at: task.updatedAt,
    completed_at: task.completedAt,
    total: rows.length,
    completed: rows.filter((row) => (task.type === 'translate' ? row.status : row.audioStatus) === 'completed').length,
    failed: rows.filter((row) => (task.type === 'translate' ? row.status : row.audioStatus) === 'failed').length,
    stale: rows.filter((row) => (task.type === 'translate' ? row.status : row.audioStatus) === 'stale').length,
  }
}

export function requireLanguage(value: unknown): LanguageCode {
  const lang = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (!isLanguageCode(lang)) throw new OverseasError('INVALID_LANGUAGE', '不支持的语言代码', 400)
  return lang
}
