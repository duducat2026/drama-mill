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

/** U5 源字幕快照 hash 与级联失效；时间回写不参与 hash。 */
import { createHash } from 'node:crypto'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { now } from '../utils/response.js'

export interface SourceSubtitleHashInput {
  storyboardId: number
  seq: number
  speaker: string | null
  speakerKind: string | null
  text: string
}

/** 与 S2 固定口径一致：SHA256(storyboardId|seq|speaker|speakerKind|text)。 */
export function hashSourceSubtitle(row: SourceSubtitleHashInput): string {
  const raw = [row.storyboardId, row.seq, row.speaker ?? '', row.speakerKind ?? '', row.text].join('|')
  return createHash('sha256').update(raw).digest('hex')
}

function positiveIds(ids: number[]): number[] {
  return [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))]
}

/** 源行变化/删除前调用：译文与目标语音一起失效，旧文件保留但禁止消费。 */
export async function invalidateSubtitleTranslations(sourceSubtitleIds: number[]): Promise<number> {
  const ids = positiveIds(sourceSubtitleIds)
  if (!ids.length) return 0
  const { db, schema } = await import('../db/index.js')
  const { markMediaDeleted } = await import('./media-registry.js')
  const oldAudio = await db.select({ audioPath: schema.subtitleTranslations.audioPath })
    .from(schema.subtitleTranslations).where(and(
      inArray(schema.subtitleTranslations.sourceSubtitleId, ids), isNull(schema.subtitleTranslations.deletedAt),
    ))
  for (const row of oldAudio) await markMediaDeleted(row.audioPath)
  const [result] = await db.update(schema.subtitleTranslations).set({
    status: 'stale',
    audioStatus: 'stale',
    error: '源字幕已变更，请重新翻译',
    audioError: '源字幕已变更，请重新配音',
    updatedAt: now(),
  }).where(and(inArray(schema.subtitleTranslations.sourceSubtitleId, ids), isNull(schema.subtitleTranslations.deletedAt)))
  return result?.affectedRows ?? 0
}

/** U3 单镜重配/清空前的统一失效入口。 */
export async function invalidateStoryboardTranslations(storyboardId: number): Promise<number> {
  const { db, schema } = await import('../db/index.js')
  const rows = await db.select({ id: schema.subtitles.id }).from(schema.subtitles)
    .where(eq(schema.subtitles.storyboardId, storyboardId))
  return invalidateSubtitleTranslations(rows.map((row) => row.id))
}

/** 整集替换分镜/清空配音前调用，避免旧 source_subtitle_id 指向已删除源行。 */
export async function invalidateEpisodeTranslations(episodeId: number): Promise<number> {
  const { db, schema } = await import('../db/index.js')
  const { markMediaDeleted } = await import('./media-registry.js')
  const oldAudio = await db.select({ audioPath: schema.subtitleTranslations.audioPath })
    .from(schema.subtitleTranslations).where(and(
      eq(schema.subtitleTranslations.episodeId, episodeId), isNull(schema.subtitleTranslations.deletedAt),
    ))
  for (const row of oldAudio) await markMediaDeleted(row.audioPath)
  const [result] = await db.update(schema.subtitleTranslations).set({
    status: 'stale',
    audioStatus: 'stale',
    error: '源字幕已变更，请重新翻译',
    audioError: '源字幕已变更，请重新配音',
    updatedAt: now(),
  }).where(and(eq(schema.subtitleTranslations.episodeId, episodeId), isNull(schema.subtitleTranslations.deletedAt)))
  return result?.affectedRows ?? 0
}

/** 人工改译文/换音色时只失效目标语音，不破坏已完成译文。 */
export async function invalidateTranslationAudio(translationId: number): Promise<number> {
  const { db, schema } = await import('../db/index.js')
  const { markMediaDeleted } = await import('./media-registry.js')
  const [oldAudio] = await db.select({ audioPath: schema.subtitleTranslations.audioPath })
    .from(schema.subtitleTranslations).where(and(
      eq(schema.subtitleTranslations.id, translationId), isNull(schema.subtitleTranslations.deletedAt),
    )).limit(1)
  await markMediaDeleted(oldAudio?.audioPath)
  const [result] = await db.update(schema.subtitleTranslations).set({
    audioStatus: 'stale',
    audioError: '译文或音色已变更，请重新配音',
    updatedAt: now(),
  }).where(and(eq(schema.subtitleTranslations.id, translationId), isNull(schema.subtitleTranslations.deletedAt)))
  return result?.affectedRows ?? 0
}
