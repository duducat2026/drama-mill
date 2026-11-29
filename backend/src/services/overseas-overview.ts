/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 出海总览：源字幕 readiness、各语言翻译/语音计数与活动任务。 */
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import type { TranslationScope } from './translate-crud.js'
import { LANGUAGE_CODES } from './translate-types.js'

export async function getOverseasOverview(scope: TranslationScope) {
  const [sources, translations, tasks, episodes] = await Promise.all([
    db.select({ status: schema.subtitles.status }).from(schema.subtitles).where(and(
      eq(schema.subtitles.episodeId, scope.episodeId), isNull(schema.subtitles.deletedAt),
    )),
    db.select().from(schema.subtitleTranslations).where(and(
      eq(schema.subtitleTranslations.userId, scope.userId),
      eq(schema.subtitleTranslations.episodeId, scope.episodeId),
      isNull(schema.subtitleTranslations.deletedAt),
    )),
    db.select({ id: schema.sysTask.id, type: schema.sysTask.type, status: schema.sysTask.status, createdAt: schema.sysTask.createdAt })
      .from(schema.sysTask).where(and(
        eq(schema.sysTask.userId, scope.userId), eq(schema.sysTask.episodeId, scope.episodeId),
        inArray(schema.sysTask.type, ['translate', 'tts', 'remake']), eq(schema.sysTask.status, 'processing'),
      )),
    db.select({ remakeConfigJson: schema.episodes.remakeConfigJson }).from(schema.episodes)
      .where(eq(schema.episodes.id, scope.episodeId)).limit(1),
  ])
  const byLanguage = Object.fromEntries(LANGUAGE_CODES.map((lang) => {
    const rows = translations.filter((row) => row.targetLang === lang)
    return [lang, {
      total: rows.length,
      completed: rows.filter((row) => row.status === 'completed').length,
      stale: rows.filter((row) => row.status === 'stale').length,
      audio_completed: rows.filter((row) => row.audioStatus === 'completed').length,
      audio_stale: rows.filter((row) => row.audioStatus === 'stale').length,
    }]
  }))
  return {
    source_lang: 'zh',
    languages: LANGUAGE_CODES,
    source_subtitles: {
      total: sources.length,
      completed: sources.filter((row) => row.status === 'completed').length,
      ready: sources.length > 0 && sources.every((row) => row.status === 'completed'),
    },
    translations: byLanguage,
    active_tasks: tasks,
    remake_config: episodes[0]?.remakeConfigJson
      ? (typeof episodes[0].remakeConfigJson === 'string' ? JSON.parse(episodes[0].remakeConfigJson) : episodes[0].remakeConfigJson)
      : null,
  }
}
