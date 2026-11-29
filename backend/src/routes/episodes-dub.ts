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
 * U3 集配音路由（挂 /api/v1/episodes，与既有 episodes 路由互补，路径不重叠）：
 * 整集配音（后台执行 + 轮询进度）、单镜重配（同步）、字幕列表、SRT 导出、清理。
 */
import { Hono } from 'hono'
import { badRequest, success } from '../utils/response.js'
import { logTaskError } from '../utils/task-logger.js'
import { dubEpisode, dubStoryboard } from '../services/tts-generation.js'
import { clearEpisodeDub, exportEpisodeSrt, listEpisodeSubtitles, assertEpisodeOwned } from '../services/subtitle-service.js'

const app = new Hono()

interface DubJob {
  status: 'running' | 'done' | 'failed'
  started_at: string
  finished_at?: string
  total_chars?: number
  total_ms?: number
  skipped?: string[]
  error?: string
}

/** 进程内配音任务表：TTS 是秒级同步链，无需持久队列；重启丢失由 subtitles 行状态兜底 */
const dubJobs = new Map<number, DubJob>()

const toId = (v: string | undefined) => parseInt(v || '', 10) || 0

// 整集配音：后台发起，立即返回（同集互斥）
app.post('/:id/dub', async (c) => {
  const user = c.get('user')
  const episodeId = toId(c.req.param('id'))
  if (!episodeId) return badRequest(c, '集 ID 无效')
  try {
    await assertEpisodeOwned(episodeId, user)
  } catch (err) {
    return badRequest(c, (err as Error).message)
  }
  const existing = dubJobs.get(episodeId)
  if (existing?.status === 'running') return success(c, { started: false, job: existing })
  const job: DubJob = { status: 'running', started_at: new Date().toISOString() }
  dubJobs.set(episodeId, job)
  dubEpisode(episodeId, user).then((r) => {
    Object.assign(job, {
      status: 'done', finished_at: new Date().toISOString(),
      total_chars: r.totalChars, total_ms: r.totalMs, skipped: r.skipped,
    })
  }).catch((err) => {
    logTaskError('TtsTask', 'episode-dub', { episodeId, error: err.message })
    Object.assign(job, { status: 'failed', finished_at: new Date().toISOString(), error: err.message })
  })
  return success(c, { started: true, job })
})

// 配音进度 + 字幕行
app.get('/:id/dub', async (c) => {
  const user = c.get('user')
  const episodeId = toId(c.req.param('id'))
  if (!episodeId) return badRequest(c, '集 ID 无效')
  try {
    const [job, subtitles] = await Promise.all([
      assertEpisodeOwned(episodeId, user).then(() => dubJobs.get(episodeId) || null),
      listEpisodeSubtitles(episodeId, user),
    ])
    return success(c, { job, subtitles })
  } catch (err) {
    return badRequest(c, (err as Error).message)
  }
})

// 单镜重配：同步执行返回逐行结果
app.post('/:id/dub/storyboard/:sbId', async (c) => {
  const user = c.get('user')
  const episodeId = toId(c.req.param('id'))
  const sbId = toId(c.req.param('sbId'))
  if (!episodeId || !sbId) return badRequest(c, '参数无效')
  try {
    await assertEpisodeOwned(episodeId, user)
    return success(c, await dubStoryboard(sbId, user))
  } catch (err) {
    return badRequest(c, (err as Error).message)
  }
})

// SRT 导出（时间轴实测 + 落 temp）
app.get('/:id/srt', async (c) => {
  const user = c.get('user')
  const episodeId = toId(c.req.param('id'))
  if (!episodeId) return badRequest(c, '集 ID 无效')
  try {
    return success(c, await exportEpisodeSrt(episodeId, user))
  } catch (err) {
    return badRequest(c, (err as Error).message)
  }
})

// 清理本集配音（行 + 音频文件）
app.delete('/:id/dub', async (c) => {
  const user = c.get('user')
  const episodeId = toId(c.req.param('id'))
  if (!episodeId) return badRequest(c, '集 ID 无效')
  try {
    if (dubJobs.get(episodeId)?.status === 'running') return badRequest(c, '本集配音进行中，请等待完成后再清理')
    return success(c, await clearEpisodeDub(episodeId, user))
  } catch (err) {
    return badRequest(c, (err as Error).message)
  }
})

export default app
