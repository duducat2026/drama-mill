/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/** U3/U4/U5 统一语言轨道：只替换字幕文本/配音路径，不改源时间轴。 */
import fs from 'fs'
import path from 'path'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { buildAssetDir, getAbsolutePath } from '../utils/storage.js'
import { OverseasError } from './overseas-errors.js'
import { hashSourceSubtitle } from './translate-source.js'
import { isLanguageCode, type LanguageCode, type LanguageSelection, type SubtitleTranslationRow } from './translate-types.js'

export interface LanguageSourceSubtitle {
  id: number
  episodeId: number
  storyboardId: number
  seq: number
  speaker: string | null
  speakerKind: string | null
  text: string
  audioPath: string | null
  durationMs: number | null
}

export interface LanguageTimelineCue {
  seq: number
  startMs: number
  endMs: number
  text: string
  clipIndex?: number
  truncated?: boolean
  sourceSubtitleId?: number
  storyboardId?: number
  sourceSeq?: number
  audioPath?: string | null
  audioDurationMs?: number | null
}

export interface ResolvedLanguageCue extends LanguageTimelineCue {
  sourceSubtitleId?: number
  audioPath: string | null
  audioDurationMs: number | null
}

export interface LanguageTrackOptions {
  episodeId: number
  dramaId: number
  userId: number
  sourceLang?: LanguageCode
  subtitleLang?: LanguageSelection | null
  dubLang?: LanguageSelection | null
}

const AUDIO_OVERFLOW_TOLERANCE_MS = 50

function targetLanguage(value: LanguageSelection | null | undefined): LanguageCode | null {
  return value && value !== 'source' && isLanguageCode(value) ? value : null
}

function requireSource(cue: LanguageTimelineCue, sourceById: Map<number, LanguageSourceSubtitle>): LanguageSourceSubtitle {
  const source = cue.sourceSubtitleId ? sourceById.get(cue.sourceSubtitleId) : undefined
  if (!source) {
    throw new OverseasError('TRANSLATION_INCOMPLETE', `字幕序号 ${cue.seq} 缺少源字幕身份`, 409, { seq: cue.seq })
  }
  return source
}

function requireUsableTranslation(
  row: SubtitleTranslationRow | undefined,
  source: LanguageSourceSubtitle,
  lang: LanguageCode,
  sourceLang: LanguageCode,
): SubtitleTranslationRow {
  if (!row) {
    throw new OverseasError('TRANSLATION_INCOMPLETE', `源字幕 ${source.seq} 缺少 ${lang} 译文`, 409, { source_subtitle_id: source.id, target_lang: lang })
  }
  const currentHash = hashSourceSubtitle(source)
  if (row.status === 'stale' || row.sourceHash !== currentHash || row.sourceText !== source.text || row.sourceLang !== sourceLang) {
    throw new OverseasError('TRANSLATION_STALE', `源字幕 ${source.seq} 的 ${lang} 译文已过期`, 409, { source_subtitle_id: source.id, target_lang: lang })
  }
  if (row.status !== 'completed' || !row.text?.trim()) {
    throw new OverseasError('TRANSLATION_INCOMPLETE', `源字幕 ${source.seq} 的 ${lang} 译文尚未完成`, 409, { source_subtitle_id: source.id, target_lang: lang })
  }
  return row
}

/** 目标语音必须位于当前租户/项目 audio 目录，且 realpath 不逃逸。 */
function resolveOwnedAudioPath(audioPath: string, options: LanguageTrackOptions): string {
  const prefix = `static/audio/${options.userId}/${options.dramaId}/`
  if (!audioPath.startsWith(prefix) || audioPath.split('/').includes('..')) {
    throw new OverseasError('AUDIO_STALE', '目标语音路径不属于当前项目', 409)
  }
  try {
    const root = fs.realpathSync(buildAssetDir('audio', options.userId, options.dramaId))
    const abs = fs.realpathSync(getAbsolutePath(audioPath))
    if (!abs.startsWith(root + path.sep) || !fs.statSync(abs).isFile()) throw new Error('invalid audio file')
    return abs
  } catch {
    throw new OverseasError('AUDIO_STALE', '目标语音文件缺失或不可访问', 409)
  }
}

/**
 * 解析字幕/配音语言。目标语言缺行、stale、空文本或语音超时均失败关闭；
 * 未传目标语言时原样返回 U3 源文本与源配音。
 */
export async function resolveLanguageTrack(
  cues: LanguageTimelineCue[],
  sources: LanguageSourceSubtitle[],
  options: LanguageTrackOptions,
): Promise<ResolvedLanguageCue[]> {
  const sourceById = new Map(sources.map((source) => [source.id, source]))
  const subtitleLang = targetLanguage(options.subtitleLang)
  const dubLang = targetLanguage(options.dubLang)
  const targetLangs = [...new Set([subtitleLang, dubLang].filter((lang): lang is LanguageCode => !!lang))]
  const rows = targetLangs.length
    ? await db.select().from(schema.subtitleTranslations).where(and(
        eq(schema.subtitleTranslations.episodeId, options.episodeId),
        eq(schema.subtitleTranslations.userId, options.userId),
        inArray(schema.subtitleTranslations.targetLang, targetLangs),
        isNull(schema.subtitleTranslations.deletedAt),
      ))
    : []
  const translationByKey = new Map(rows.map((row) => [`${row.targetLang}|${row.sourceSubtitleId}`, row]))
  const sourceLang = options.sourceLang || 'zh'

  return cues.map((cue) => {
    const source = subtitleLang || dubLang ? requireSource(cue, sourceById) : undefined
    let text = cue.text
    let audioPath = source?.audioPath ?? cue.audioPath ?? null
    let audioDurationMs = source?.durationMs ?? cue.audioDurationMs ?? null

    if (subtitleLang && source) {
      const row = translationByKey.get(`${subtitleLang}|${source.id}`)
      text = requireUsableTranslation(row, source, subtitleLang, sourceLang).text!
    }

    if (dubLang && source) {
      const row = requireUsableTranslation(translationByKey.get(`${dubLang}|${source.id}`), source, dubLang, sourceLang)
      if (row.audioStatus !== 'completed' || row.audioText !== row.text || !row.audioPath) {
        throw new OverseasError('AUDIO_STALE', `源字幕 ${source.seq} 的 ${dubLang} 语音不可用`, 409, { source_subtitle_id: source.id, target_lang: dubLang })
      }
      if (!Number.isFinite(row.audioDurationMs) || (row.audioDurationMs || 0) <= 0) {
        throw new OverseasError('AUDIO_DURATION_MISMATCH', `源字幕 ${source.seq} 的目标语音缺少有效时长`, 409)
      }
      const cueDuration = cue.endMs - cue.startMs
      if ((row.audioDurationMs || 0) > cueDuration + AUDIO_OVERFLOW_TOLERANCE_MS) {
        throw new OverseasError('AUDIO_DURATION_MISMATCH', `源字幕 ${source.seq} 的目标语音超出字幕时长 ${(row.audioDurationMs || 0) - cueDuration}ms`, 409)
      }
      resolveOwnedAudioPath(row.audioPath, options)
      audioPath = row.audioPath
      audioDurationMs = row.audioDurationMs
    }

    return {
      ...cue,
      text,
      sourceSubtitleId: source?.id ?? cue.sourceSubtitleId,
      storyboardId: source?.storyboardId ?? cue.storyboardId,
      sourceSeq: source?.seq ?? cue.sourceSeq,
      audioPath,
      audioDurationMs,
    }
  })
}
