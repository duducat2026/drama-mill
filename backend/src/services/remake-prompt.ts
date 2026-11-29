/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 重制提示词：目标语对白、风格、幅度约束与按顺序排列的图片参考。 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { OverseasError } from './overseas-errors.js'
import { hashSourceSubtitle } from './translate-source.js'
import type { LanguageCode } from './translate-types.js'
import type { TranslationScope } from './translate-crud.js'
import { buildRemakePrompt, type RemakeConfig, type RemakeReference } from './remake-protocol.js'
import { resolveRemakeFrame } from './remake-paths.js'
import { getRemakeShotSubjects } from './remake-subjects.js'

/** 目标语对白只来源已完成且 hash 匹配的翻译行；缺行或 stale 失败关闭。 */
export async function loadShotDialogue(scope: TranslationScope, storyboardId: number, targetLang: LanguageCode): Promise<string> {
  const sources = await db.select().from(schema.subtitles).where(and(
    eq(schema.subtitles.episodeId, scope.episodeId),
    eq(schema.subtitles.storyboardId, storyboardId),
    eq(schema.subtitles.status, 'completed'),
    isNull(schema.subtitles.deletedAt),
  )).orderBy(asc(schema.subtitles.seq), asc(schema.subtitles.id))
  if (!sources.length) return ''
  const translations = await db.select().from(schema.subtitleTranslations).where(and(
    eq(schema.subtitleTranslations.userId, scope.userId),
    eq(schema.subtitleTranslations.episodeId, scope.episodeId),
    eq(schema.subtitleTranslations.targetLang, targetLang),
    inArray(schema.subtitleTranslations.sourceSubtitleId, sources.map((source) => source.id)),
    isNull(schema.subtitleTranslations.deletedAt),
  ))
  const bySource = new Map(translations.map((row) => [row.sourceSubtitleId, row]))
  return sources.map((source) => {
    const row = bySource.get(source.id)
    if (!row) throw new OverseasError('TRANSLATION_INCOMPLETE', `分镜 ${storyboardId} 存在未翻译台词`, 409, { source_subtitle_id: source.id })
    const currentHash = hashSourceSubtitle(source)
    if (row.status === 'stale' || row.sourceHash !== currentHash || row.sourceText !== source.text || row.sourceLang !== 'zh') {
      throw new OverseasError('TRANSLATION_STALE', `分镜 ${storyboardId} 的目标语对白已过期`, 409, { source_subtitle_id: source.id })
    }
    if (row.status !== 'completed' || !row.text?.trim()) {
      throw new OverseasError('TRANSLATION_INCOMPLETE', `分镜 ${storyboardId} 的目标语对白尚未完成`, 409, { source_subtitle_id: source.id })
    }
    return `${source.speaker || '旁白'}: ${row.text.trim()}`
  }).join('\n')
}

export async function buildShotRemakePrompt(
  scope: TranslationScope,
  storyboard: typeof schema.storyboards.$inferSelect,
  config: RemakeConfig,
  stylePrompt: string,
) {
  const basePrompt = storyboard.videoPrompt || storyboard.description || storyboard.imagePrompt || ''
  if (!basePrompt.trim()) throw new OverseasError('INVALID_REMAKE_CONFIG', `分镜 ${storyboard.storyboardNumber} 缺少视频提示词`, 400)
  const shot = config.shots.find((item) => item.storyboard_id === storyboard.id)
  const referenceMode = shot?.reference_mode || 'none'
  const references: RemakeReference[] = []
  if (referenceMode !== 'none') {
    if (!shot?.frame_path) throw new OverseasError('INVALID_REMAKE_CONFIG', `分镜 ${storyboard.storyboardNumber} 尚未选择参考帧`, 400)
    const frame = resolveRemakeFrame(scope, shot.frame_path)
    references.push({ name: referenceMode === 'previous' ? '上一镜参考帧' : '当前镜原画面参考帧', path: frame.relativePath })
  }
  const { subjects } = await getRemakeShotSubjects(scope, storyboard.id)
  for (const subject of subjects) {
    if (subject.image_path) references.push({ name: `${subject.kind}:${subject.name}`, path: subject.image_path })
  }
  const seen = new Set<string>()
  const orderedReferences = references.filter((reference) => {
    if (seen.has(reference.path) || seen.size >= 9) return false
    seen.add(reference.path)
    return true
  })
  const dialogue = await loadShotDialogue(scope, storyboard.id, config.target_lang)
  return {
    prompt: buildRemakePrompt({
      basePrompt,
      dialogue,
      targetLang: config.target_lang,
      stylePrompt,
      remakeMode: config.remake_mode,
      localization: config.localization,
      references: orderedReferences,
    }),
    referenceImageUrls: orderedReferences.map((reference) => reference.path),
    subjects,
  }
}
