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
 * 成片拼接接口：发起拼接 / 最新状态 / 成片列表 / 删除成片
 * 删除 = 记录软删 + 物理文件立即回收（成片占磁盘大）+ 解除剧集播放引用
 */
import { Hono } from 'hono'
import fs from 'node:fs'
import { and, eq, isNull } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { success, badRequest, notFound, now } from '../utils/response.js'
import { mergeEpisodeVideos } from '../services/ffmpeg-merge.js'
import { toSnakeCase } from '../utils/transform.js'
import { getAbsolutePath, localFileSize } from '../utils/storage.js'
import { posterPathFor } from '../utils/video-poster.js'
import { getEpisodeForActor } from '../services/project-access.js'
import { projectActor } from '../utils/workspace-scope.js'
import type { MergeEffects } from '../services/audio-mix.js'
import { logTaskError, logTaskStart, logTaskSuccess } from '../utils/task-logger.js'
import { parseLanguageSelection, type LanguageSelection } from '../services/translate-types.js'
import { markMediaDeleted } from '../services/media-registry.js'

const app = new Hono()

/** 该集未删除的拼接记录（按 id 升序，取尾即最新） */
function liveMerges(episodeId: number) {
  return db.select().from(schema.videoMerges)
    .where(and(eq(schema.videoMerges.episodeId, episodeId), isNull(schema.videoMerges.deletedAt)))
}

/** 列表行附建成片字节数 */
const withMergedSize = (m: typeof schema.videoMerges.$inferSelect) => ({
  ...toSnakeCase(m),
  merged_size: localFileSize(m.mergedUrl),
})

/** 解析拼接后效果参数（U3）：无 audio/subtitle/bgm 字段时返回 null 走原链路 */
export function parseEffects(body: any): MergeEffects | null {
  const audio = body?.audio
  const subtitleRaw = String(body?.subtitle || '').toLowerCase()
  const subtitle: MergeEffects['subtitle'] = subtitleRaw === 'hard' || subtitleRaw === 'soft' ? subtitleRaw : 'none'
  const dub = audio?.mode === 'dub'
  const subtitleLang = parseOptionalLanguage(body?.subtitle_lang)
  const dubLang = parseOptionalLanguage(body?.dub_lang)
  const bgmPath = typeof audio?.bgm_path === 'string' ? audio.bgm_path.trim() : ''
  // BGM 只收本站存储相对路径，杜绝任意本地文件读取
  if (bgmPath && !bgmPath.startsWith('static/')) throw new Error('BGM 必须为平台素材库内的文件')
  const volume = Number(audio?.bgm_volume)
  if (!dub && subtitle === 'none' && !bgmPath) return null
  return { dub, subtitle, subtitle_lang: subtitleLang, dub_lang: dubLang, bgm_path: bgmPath || undefined, bgm_volume: Number.isFinite(volume) ? volume : undefined }
}

function parseOptionalLanguage(value: unknown): LanguageSelection | undefined {
  if (value == null || value === '') return undefined
  const parsed = parseLanguageSelection(value)
  if (!parsed) throw new Error('不支持的语言代码')
  return parsed
}

// POST /episodes/:id/merge — 发起拼接镜头视频(body.storyboard_ids 可选,只拼所选; audio/subtitle 追加混音后阶段)
app.post('/episodes/:id/merge', async (c) => {
  const user = c.get('user')
  const episodeId = Number(c.req.param('id'))
  const ep = await getEpisodeForActor(projectActor(c), episodeId, 'edit')

  let storyboardIds: number[] | undefined
  let effects: MergeEffects | null = null
  let body: any = {}
  try { body = await c.req.json() } catch { /* 无 body 时拼接全部 */ }
  if (Array.isArray(body?.storyboard_ids)) {
    storyboardIds = body.storyboard_ids.map(Number).filter(Boolean)
  }
  try {
    effects = parseEffects(body)
  } catch (err: any) {
    return badRequest(c, err.message || '拼接参数无效')
  }

  try {
    logTaskStart('MergeAPI', 'episode-merge', { episodeId, dramaId: ep.dramaId, storyboardIds, effects: effects ? `${effects.dub ? 'dub,' : ''}${effects.subtitle}` : 'off' })
    const mergeId = await mergeEpisodeVideos(episodeId, ep.dramaId, storyboardIds, user.id, effects)
    logTaskSuccess('MergeAPI', 'episode-merge', { episodeId, mergeId })
    return success(c, { merge_id: mergeId, status: 'processing' })
  } catch (err: any) {
    logTaskError('MergeAPI', 'episode-merge', { episodeId, error: err.message })
    return badRequest(c, err.message)
  }
})

// GET /episodes/:id/merge — 查询最新拼接状态（已删除的成片不再返回）
app.get('/episodes/:id/merge', async (c) => {
  const episodeId = Number(c.req.param('id'))
  await getEpisodeForActor(projectActor(c), episodeId, 'view')
  const merges = await liveMerges(episodeId)

  const latest = merges[merges.length - 1]
  if (!latest) return success(c, null)

  return success(c, withMergedSize(latest))
})

// GET /episodes/:id/merges — 成片列表(全部拼接记录,新的在前,最多 30 条)
app.get('/episodes/:id/merges', async (c) => {
  const episodeId = Number(c.req.param('id'))
  await getEpisodeForActor(projectActor(c), episodeId, 'view')
  const merges = await liveMerges(episodeId)
  merges.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
  return success(c, merges.slice(0, 30).map(withMergedSize))
})

// DELETE /episodes/:id/merges/:mergeId — 删除成片（软删记录 + 物理移除成片与海报帧，释放磁盘）
app.delete('/episodes/:id/merges/:mergeId', async (c) => {
  const episodeId = Number(c.req.param('id'))
  const mergeId = Number(c.req.param('mergeId'))
  const ep = await getEpisodeForActor(projectActor(c), episodeId, 'edit')

  const [merge] = await db.select().from(schema.videoMerges)
    .where(and(eq(schema.videoMerges.id, mergeId), isNull(schema.videoMerges.deletedAt)))
  if (!merge || merge.episodeId !== episodeId) return notFound(c, '成片不存在')
  if (merge.status === 'pending' || merge.status === 'processing') {
    return badRequest(c, '拼接进行中，请完成后再删除')
  }

  logTaskStart('MergeAPI', 'delete-merge', { mergeId, episodeId })
  await db.update(schema.videoMerges).set({ deletedAt: now() })
    .where(eq(schema.videoMerges.id, mergeId))

  // 当前集播放地址指向被删成片时解除引用，避免前端拿到 404 地址
  if (merge.mergedUrl && ep.videoUrl === merge.mergedUrl) {
    await db.update(schema.episodes).set({ videoUrl: null, updatedAt: now() })
      .where(eq(schema.episodes.id, episodeId))
  }

  // 物理删除成片与海报帧（成片体积大，及时回收磁盘；文件缺失静默跳过）
  for (const rel of [merge.mergedUrl, merge.mergedUrl && posterPathFor(merge.mergedUrl)]) {
    if (!rel) continue
    await markMediaDeleted(rel)
    try { fs.unlinkSync(getAbsolutePath(rel)) } catch { /* 文件可能已不存在 */ }
  }
  logTaskSuccess('MergeAPI', 'delete-merge', { mergeId, episodeId })
  return success(c)
})

export default app
