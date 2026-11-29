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

/**
 * U3 字幕服务：subtitles 行查询、集级 SRT 导出（时间轴以 ffprobe 实测镜长为准，
 * DB duration 兜底）、重配清理、项目旁白音色设置。
 */
import fs from 'fs'
import path from 'path'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { v4 as uuid } from 'uuid'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { categoryDir, getAbsolutePath } from '../utils/storage.js'
import { runFfprobe } from '../utils/ffmpeg.js'
import { buildSrt } from '../utils/srt.js'
import { computeEpisodeTimeline, type TimelineClip, type TimelineLine } from '../utils/subtitle-timeline.js'
import { invalidateEpisodeTranslations } from './translate-source.js'
import type { AuthUser } from './auth.js'
import { markMediaDeleted, registerMediaFile } from './media-registry.js'
import { ensureWorkspaceCapacityFor } from './workspace-quota.js'

/** 集归属校验：drama → user_id 直连（管理员内部链路不经此函数） */
export async function assertEpisodeOwned(episodeId: number, user: AuthUser) {
  const [ep] = await db.select({ id: schema.episodes.id, dramaId: schema.episodes.dramaId })
    .from(schema.episodes).where(eq(schema.episodes.id, episodeId)).limit(1)
  if (!ep) throw new Error('集不存在')
  const [drama] = await db.select({ userId: schema.dramas.userId }).from(schema.dramas).where(eq(schema.dramas.id, ep.dramaId)).limit(1)
  if (!drama || drama.userId !== user.id) throw new Error('无权访问该集')
  return ep
}

/** 集字幕行（含失败行，前端分色展示） */
export async function listEpisodeSubtitles(episodeId: number, user: AuthUser) {
  await assertEpisodeOwned(episodeId, user)
  const rows = await db.select().from(schema.subtitles)
    .where(and(eq(schema.subtitles.episodeId, episodeId), isNull(schema.subtitles.deletedAt)))
    .orderBy(asc(schema.subtitles.storyboardId), asc(schema.subtitles.seq))
  return rows.map((r) => ({
    id: r.id, storyboard_id: r.storyboardId, seq: r.seq, speaker: r.speaker,
    speaker_kind: r.speakerKind, text: r.text, audio_path: r.audioPath,
    duration_ms: r.durationMs, start_ms: r.startMs, end_ms: r.endMs,
    status: r.status, error: r.error,
  }))
}

/** ffprobe 实测镜视频毫秒时长；文件缺失/无音轨探测失败回退 DB 秒数 */
async function clipDurationMs(videoUrl: string | null, dbSeconds: number | null): Promise<number> {
  if (videoUrl) {
    try {
      const abs = getAbsolutePath(videoUrl.replace(/^\/?static\//, 'static/'))
      if (fs.existsSync(abs)) {
        const out = await runFfprobe(['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', abs])
        const sec = Number(out.trim())
        if (Number.isFinite(sec) && sec > 0) return Math.round(sec * 1000)
      }
    } catch { /* 回退 DB 值 */ }
  }
  return Math.max(0, Math.round((dbSeconds || 0) * 1000))
}

/** 集级时间轴构建（SRT 导出与混音后阶段共用）：completed 配音行按镜分组 + 实测镜长 */
export async function buildEpisodeSubtitleTimeline(episodeId: number): Promise<{
  cues: ReturnType<typeof computeEpisodeTimeline>['cues']
  warnings: string[]
  sbs: typeof schema.storyboards.$inferSelect[]
  subs: typeof schema.subtitles.$inferSelect[]
}> {
  const sbs = await db.select().from(schema.storyboards)
    .where(and(eq(schema.storyboards.episodeId, episodeId), isNull(schema.storyboards.deletedAt)))
    .orderBy(asc(schema.storyboards.storyboardNumber))
  const subs = await db.select().from(schema.subtitles)
    .where(and(eq(schema.subtitles.episodeId, episodeId), eq(schema.subtitles.status, 'completed'), isNull(schema.subtitles.deletedAt)))
    .orderBy(asc(schema.subtitles.seq), asc(schema.subtitles.id))
  const storyboardOrder = new Map(sbs.map((sb, index) => [sb.id, index]))
  subs.sort((a, b) =>
    (storyboardOrder.get(a.storyboardId) ?? Number.MAX_SAFE_INTEGER) - (storyboardOrder.get(b.storyboardId) ?? Number.MAX_SAFE_INTEGER)
    || a.seq - b.seq || a.id - b.id)

  const byStoryboard = new Map<number, TimelineLine[]>()
  for (const s of subs) {
    const list = byStoryboard.get(s.storyboardId) || []
    list.push({
      speaker: s.speaker || '旁白',
      speakerKind: (s.speakerKind as 'role' | 'narrator') || 'role',
      text: s.text,
      shotIndex: 0,
      audioMs: s.durationMs || undefined,
      sourceSubtitleId: s.id,
      storyboardId: s.storyboardId,
      sourceSeq: s.seq,
    })
    byStoryboard.set(s.storyboardId, list)
  }
  if (!byStoryboard.size) throw new Error('本集还没有已完成的配音行，先导台词并配音后再导出字幕')

  const clips: TimelineClip[] = []
  for (const sb of sbs) {
    const url = sb.videoUrl || sb.composedVideoUrl
    clips.push({ durationMs: await clipDurationMs(url, sb.duration), lines: byStoryboard.get(sb.id) || [] })
  }
  const { cues, warnings } = computeEpisodeTimeline(clips)
  return { cues, warnings, sbs, subs }
}

/**
 * 集级 SRT 导出：时间轴构建 → buildSrt → 落 temp 类目 + 回写 start/end 毫秒。
 */
export async function exportEpisodeSrt(episodeId: number, user: AuthUser): Promise<{ srt: string; path: string; warnings: string[] }> {
  const ep = await assertEpisodeOwned(episodeId, user)
  const { cues, warnings } = await buildEpisodeSubtitleTimeline(episodeId)
  const srt = buildSrt(cues)
  await ensureWorkspaceCapacityFor({
    userId: user.id, workspaceId: user.workspaceId, dramaId: ep.dramaId,
  }, Buffer.byteLength(srt, 'utf8'))

  const dir = categoryDir('temp')
  fs.mkdirSync(dir, { recursive: true })
  const file = `episode-${episodeId}-${uuid().slice(0, 8)}.srt`
  const relativePath = `static/temp/${file}`
  fs.writeFileSync(path.join(dir, file), srt, 'utf8')
  await registerMediaFile(relativePath, {
    userId: user.id, workspaceId: user.workspaceId, dramaId: ep.dramaId, episodeId,
  })

  // 时间轴回写只按源字幕 ID；重复台词不再通过文本池消费匹配。
  for (const cue of cues) {
    if (!cue.sourceSubtitleId) continue
    await db.update(schema.subtitles)
      .set({ startMs: cue.startMs, endMs: cue.endMs, updatedAt: now() })
      .where(and(eq(schema.subtitles.id, cue.sourceSubtitleId), eq(schema.subtitles.episodeId, episodeId)))
  }
  return { srt, path: relativePath, warnings }
}

/** 清理集配音：软删 subtitles 行并删除本地音频文件 */
export async function clearEpisodeDub(episodeId: number, user: AuthUser) {
  await assertEpisodeOwned(episodeId, user)
  const rows = await db.select().from(schema.subtitles).where(eq(schema.subtitles.episodeId, episodeId))
  await invalidateEpisodeTranslations(episodeId)
  for (const r of rows) {
    if (r.audioPath) {
      await markMediaDeleted(r.audioPath)
      try { fs.rmSync(getAbsolutePath(r.audioPath), { force: true }) } catch { /* 文件缺失不阻断 */ }
    }
  }
  await db.delete(schema.subtitles).where(eq(schema.subtitles.episodeId, episodeId))
  return { removed: rows.length }
}

/** 设置项目旁白音色（voices.key 必须存在且可见） */
export async function setNarratorVoice(user: AuthUser, dramaId: number, voiceKey: string) {
  const [drama] = await db.select({ id: schema.dramas.id }).from(schema.dramas)
    .where(and(eq(schema.dramas.id, dramaId), eq(schema.dramas.userId, user.id))).limit(1)
  if (!drama) throw new Error('项目不存在或无权限')
  const key = (voiceKey || '').trim()
  if (!key) throw new Error('请提供音色 key')
  const voices = await db.select().from(schema.voices)
    .where(and(eq(schema.voices.key, key), isNull(schema.voices.deletedAt)))
  const hit = voices.find((v) => v.userId === null || v.userId === user.id)
  if (!hit) throw new Error('音色不存在或无权限')
  await db.update(schema.dramas).set({ narratorVoiceId: key, updatedAt: now() }).where(eq(schema.dramas.id, dramaId))
  return { drama_id: dramaId, narrator_voice_id: key }
}
