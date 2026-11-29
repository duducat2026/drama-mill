/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U4 编辑版 MP4：启动时冻结 snapshot，异步写入既有 video_merges。 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { db, getInsertId, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { buildAssetDir, getStorageRoot, tenantNestedPath } from '../utils/storage.js'
import { checkFfmpegSuite, runFfmpeg, runFfprobe } from '../utils/ffmpeg.js'
import { extractVideoPoster } from '../utils/video-poster.js'
import { registerMediaFiles, markMediaDeleted } from './media-registry.js'
import { ensureWorkspaceCapacityFor } from './workspace-quota.js'
import {
  estimateStoredOutputBytes, VIDEO_OUTPUT_MULTIPLIER, VIDEO_OUTPUT_OVERHEAD_BYTES,
} from './workspace-output.js'
import { logTaskError, logTaskStart, logTaskSuccess, logTaskWarn } from '../utils/task-logger.js'
import { buildSrt } from '../utils/srt.js'
import { detectCjkFont } from './audio-mix.js'
import { EditError } from './edit-types.js'
import { resolveEditProject, type ResolvedEditProject } from './edit-project.js'
import {
  buildEditClipArgs, buildEditDubArgs, buildEditHardSubtitleArgs,
  buildEditSoftSubtitleArgs, buildEditTimelineArgs,
} from './edit-render-args.js'

type Episode = Pick<typeof schema.episodes.$inferSelect,
  'id' | 'dramaId' | 'episodeNumber' | 'title' | 'videoUrl' | 'updatedAt' | 'editConfigJson'>
type Drama = typeof schema.dramas.$inferSelect

export async function startEditRender(ep: Episode, drama: Drama, userId: number): Promise<number> {
  const project = await resolveEditProject(ep, drama, userId, true)
  const estimatedOutput = estimateStoredOutputBytes(
    project.placement.map(p => project.media.get(p.storyboardId)!.relativePath),
    { multiplier: VIDEO_OUTPUT_MULTIPLIER, overheadBytes: VIDEO_OUTPUT_OVERHEAD_BYTES },
  )
  await ensureWorkspaceCapacityFor({ userId, dramaId: ep.dramaId }, estimatedOutput)
  const suite = await checkFfmpegSuite()
  if (!suite.ffmpeg || !suite.ffprobe) throw new EditError(400, '本机 ffmpeg/ffprobe 不可用，无法渲染编辑版')
  const title = ep.title || `${drama.title} · 第 ${ep.episodeNumber} 集`
  const scenes = JSON.stringify(project.placement.map(p => project.media.get(p.storyboardId)!.relativePath))
  const createdAt = now()
  const result = await db.insert(schema.videoMerges).values({
    episodeId: ep.id, dramaId: ep.dramaId, userId, title,
    provider: 'ffmpeg', model: 'ffmpeg-edit-v1', status: 'processing', scenes, createdAt,
  })
  const mergeId = getInsertId(result)
  logTaskStart('EditRender', 'episode-edit', { mergeId, episodeId: ep.id, dramaId: ep.dramaId, clips: project.placement.length })
  renderEdit(mergeId, ep, userId, project).catch(async err => {
    const message = safeRenderError(err, project)
    logTaskError('EditRender', 'episode-edit', { mergeId, episodeId: ep.id, error: message })
    await db.update(schema.videoMerges).set({ status: 'failed', errorMsg: message }).where(eq(schema.videoMerges.id, mergeId))
  })
  return mergeId
}

async function renderEdit(mergeId: number, ep: Episode, userId: number, project: ResolvedEditProject): Promise<void> {
  const outputDir = buildAssetDir('merged', userId, ep.dramaId)
  fs.mkdirSync(outputDir, { recursive: true })
  const tempRoot = path.join(getStorageRoot(), 'temp')
  fs.mkdirSync(tempRoot, { recursive: true })
  const tempDir = fs.mkdtempSync(path.join(tempRoot, `u4-render-${mergeId}-`))
  const outputAbs = path.join(outputDir, `${randomUUID()}.mp4`)
  const warnings: string[] = []
  let mergedUrl: string | null = null
  try {
    const width = evenSize(Math.max(...project.placement.map(p => project.media.get(p.storyboardId)!.width)))
    const height = evenSize(Math.max(...project.placement.map(p => project.media.get(p.storyboardId)!.height)))
    const clipPaths: string[] = []
    for (let i = 0; i < project.placement.length; i++) {
      const clip = project.placement[i]
      const clipPath = path.join(tempDir, `clip-${String(i).padStart(4, '0')}.mp4`)
      await runFfmpeg(buildEditClipArgs({
        clip, media: project.media.get(clip.storyboardId)!, outputAbs: clipPath, width, height,
      }), 20 * 60_000)
      clipPaths.push(clipPath)
    }

    let workAbs = path.join(tempDir, 'timeline.mp4')
    await runFfmpeg(buildEditTimelineArgs({ clips: clipPaths, placement: project.placement, outputAbs: workAbs }), 45 * 60_000)
    const durationUs = project.placement[project.placement.length - 1].endUs

    const dubs = project.config.dub_enabled
      ? project.cues.filter(c => c.audioAbs).map(cue => ({ cue, abs: cue.audioAbs! }))
      : []
    if (dubs.length) {
      const mixed = path.join(tempDir, 'dub.mp4')
      await runFfmpeg(buildEditDubArgs({ baseAbs: workAbs, outputAbs: mixed, durationUs, dubs }), 20 * 60_000)
      workAbs = mixed
    } else if (project.config.dub_enabled) {
      warnings.push('配音已开启，但没有可用旁白，成片保持原声')
    }

    if (project.config.subtitle_enabled) {
      if (!project.cues.length) {
        warnings.push('字幕已开启，但没有可用字幕行')
      } else {
        const srtAbs = path.join(tempDir, 'subtitles.srt')
        fs.writeFileSync(srtAbs, buildSrt(project.cues.map(c => ({
          seq: c.seq, startMs: Math.round(c.startUs / 1000), endMs: Math.round(c.endUs / 1000), text: c.text,
        }))), 'utf8')
        const font = detectCjkFont()
        let burned = false
        if (font) {
          const hard = path.join(tempDir, 'hard.mp4')
          try {
            await runFfmpeg(buildEditHardSubtitleArgs(workAbs, srtAbs, hard, font), 30 * 60_000)
            workAbs = hard
            burned = true
          } catch {
            warnings.push('硬字幕烧录失败，已降级为软字幕')
          }
        } else {
          warnings.push('未探测到 CJK 字体，已降级为软字幕')
        }
        if (!burned) {
          const soft = path.join(tempDir, 'soft.mp4')
          await runFfmpeg(buildEditSoftSubtitleArgs(workAbs, srtAbs, soft, project.config.subtitle_lang), 10 * 60_000)
          workAbs = soft
        }
      }
    }

    fs.copyFileSync(workAbs, outputAbs)
    const durationSeconds = await probeDuration(outputAbs)
    if (!durationSeconds) throw new Error('渲染产物无法读取时长')
    if (durationSeconds + 0.25 < durationUs / 1_000_000) throw new Error('渲染产物时长短于工程时间轴')
    const duration = Math.max(1, Math.round(durationSeconds))
    mergedUrl = `static/merged/${tenantNestedPath(userId, ep.dramaId)}/${path.basename(outputAbs)}`
    const posterPath = await extractVideoPoster(mergedUrl)
    await registerMediaFiles([mergedUrl, posterPath], { userId, dramaId: ep.dramaId, episodeId: ep.id })
    const completedAt = now()
    await db.update(schema.videoMerges).set({ status: 'completed', mergedUrl, duration, completedAt })
      .where(eq(schema.videoMerges.id, mergeId))
    await db.update(schema.episodes).set({ videoUrl: mergedUrl, updatedAt: completedAt })
      .where(eq(schema.episodes.id, ep.id))
    logTaskSuccess('EditRender', 'episode-edit', { mergeId, episodeId: ep.id, duration, clips: project.placement.length, warnings: warnings.length })
    if (warnings.length) logTaskWarn('EditRender', 'warnings', { mergeId, warnings })
  } catch (err) {
    if (mergedUrl) await markMediaDeleted(mergedUrl)
    try { fs.rmSync(outputAbs, { force: true }) } catch { /* 失败产物不残留 */ }
    throw new Error(safeRenderError(err, project, tempDir, outputDir))
  } finally {
    try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch { /* 清理异常不覆盖任务结果 */ }
  }
}

function evenSize(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2)
}

async function probeDuration(abs: string): Promise<number> {
  const out = await runFfprobe(['-v', 'error', '-print_format', 'json', '-show_format', abs])
  const meta = JSON.parse(out) as { format?: { duration?: string } }
  const duration = Number(meta.format?.duration || 0)
  return Number.isFinite(duration) && duration > 0 ? duration : 0
}

function safeRenderError(err: unknown, project: ResolvedEditProject, tempDir = '', outputDir = ''): string {
  let message = (err as Error)?.message || '编辑版渲染失败'
  for (const [storyboardId, media] of project.media) {
    if (media.abs) message = message.split(media.abs).join(`分镜 ${storyboardId} 素材`)
  }
  for (const cue of project.cues) {
    if (cue.audioAbs) message = message.split(cue.audioAbs).join(`字幕 ${cue.id} 配音`)
  }
  if (tempDir) message = message.split(tempDir).join('[临时目录]')
  if (outputDir) message = message.split(outputDir).join('[成片目录]')
  return message.slice(0, 1000)
}
