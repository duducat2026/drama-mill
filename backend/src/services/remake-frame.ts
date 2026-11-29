/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 原画面抽帧：真实时长定位、租户落盘，并写回当前镜的重制配置。 */
import fs from 'node:fs'
import { runFfmpeg, runFfprobe } from '../utils/ffmpeg.js'
import { frameExtractionSeekMs, frameSeekMs, normalizeFramePercent } from '../utils/frame-time.js'
import { OverseasError } from './overseas-errors.js'
import { WorkspaceUsageError } from '../utils/workspace-usage-math.js'
import { ensureWorkspaceCapacityFor } from './workspace-quota.js'
import { markMediaDeleted, registerMediaFile } from './media-registry.js'
import type { TranslationScope } from './translate-crud.js'
import { getRemakeConfig, listRemakeStoryboards, saveRemakeConfig } from './remake-config.js'
import { createRemakeFramePath, resolveRemakeFrame, resolveRemakeVideo } from './remake-paths.js'

const FRAME_ESTIMATE_BYTES = 16 * 1024 * 1024

export interface ExtractRemakeFrameInput {
  storyboard_id?: unknown
  source_storyboard_id?: unknown
  percent?: unknown
}

function positiveId(value: unknown): number {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) throw new OverseasError('INVALID_REMAKE_CONFIG', '分镜 ID 无效', 400)
  return id
}

function frameIntervalMs(value: unknown): number {
  if (typeof value !== 'string') return 40
  const [numerator, denominator] = value.split('/').map(Number)
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || numerator <= 0 || denominator <= 0) return 40
  return 1000 / (numerator / denominator)
}

async function probeVideo(absPath: string): Promise<{ durationMs: number; frameIntervalMs: number }> {
  const raw = await runFfprobe([
    '-v', 'error', '-select_streams', 'v:0', '-show_entries',
    'stream=avg_frame_rate,r_frame_rate:format=duration', '-of', 'json', absPath,
  ])
  const value = JSON.parse(raw) as {
    format?: { duration?: unknown }
    streams?: Array<{ avg_frame_rate?: unknown; r_frame_rate?: unknown }>
  }
  const durationMs = Number(value.format?.duration) * 1000
  if (!Number.isFinite(durationMs) || durationMs <= 0) throw new Error('ffprobe 未返回有效视频时长')
  const stream = value.streams?.[0]
  const interval = frameIntervalMs(stream?.avg_frame_rate)
  return { durationMs, frameIntervalMs: interval === 40 ? frameIntervalMs(stream?.r_frame_rate) : interval }
}

export async function extractRemakeFrame(scope: TranslationScope, input: ExtractRemakeFrameInput) {
  const storyboardId = positiveId(input.storyboard_id)
  const sourceStoryboardId = input.source_storyboard_id == null ? storyboardId : positiveId(input.source_storyboard_id)
  const config = await getRemakeConfig(scope)
  if (!config) throw new OverseasError('INVALID_REMAKE_CONFIG', '请先保存重制配置再选择参考帧', 400)
  const storyboards = await listRemakeStoryboards(scope)
  const target = storyboards.find((storyboard) => storyboard.id === storyboardId)
  const source = storyboards.find((storyboard) => storyboard.id === sourceStoryboardId)
  if (!target || !source) throw new OverseasError('INVALID_REMAKE_CONFIG', '源或目标分镜不属于当前集', 400)
  if (sourceStoryboardId !== storyboardId && source.storyboardNumber >= target.storyboardNumber) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '上一镜参考必须指向更早的分镜', 400)
  }
  if (!source.videoUrl) throw new OverseasError('FRAME_EXTRACTION_FAILED', '源分镜尚无可用视频', 409)
  const video = resolveRemakeVideo(scope, source.videoUrl)
  await ensureWorkspaceCapacityFor({ userId: scope.userId, dramaId: scope.dramaId }, FRAME_ESTIMATE_BYTES)
  const output = createRemakeFramePath(scope)
  const previousFramePath = config.shots.find((shot) => shot.storyboard_id === storyboardId)?.frame_path ?? null
  let registered = false
  try {
    const { durationMs, frameIntervalMs: intervalMs } = await probeVideo(video.abs)
    const percent = normalizeFramePercent(input.percent)
    const seekMs = frameSeekMs(durationMs, percent)
    const extractionSeekMs = frameExtractionSeekMs(durationMs, percent, intervalMs)
    await runFfmpeg([
      '-y', '-ss', (extractionSeekMs / 1000).toFixed(3), '-i', video.abs,
      '-frames:v', '1', '-q:v', '2', output.abs,
    ], 60_000)
    if (!fs.statSync(output.abs).isFile() || fs.statSync(output.abs).size <= 0) throw new Error('抽帧输出为空')
    await registerMediaFile(output.relativePath, {
      userId: scope.userId, dramaId: scope.dramaId, episodeId: scope.episodeId,
    })
    registered = true
    const referenceMode = sourceStoryboardId === storyboardId ? 'current' : 'previous'
    const shots = config.shots.filter((shot) => shot.storyboard_id !== storyboardId)
    shots.push({
      storyboard_id: storyboardId,
      reference_mode: referenceMode,
      frame_source_storyboard_id: sourceStoryboardId,
      frame_path: output.relativePath,
      frame_percent: percent,
    })
    await saveRemakeConfig(scope, { ...config, shots })
    if (previousFramePath && previousFramePath !== output.relativePath) {
      try {
        await markMediaDeleted(previousFramePath)
        fs.rmSync(resolveRemakeFrame(scope, previousFramePath).abs, { force: true })
      } catch { /* 旧参考帧清理失败不覆盖新配置 */ }
    }
    return {
      storyboard_id: storyboardId,
      source_storyboard_id: sourceStoryboardId,
      reference_mode: referenceMode,
      frame_path: output.relativePath,
      frame_percent: percent,
      duration_ms: Math.round(durationMs),
      seek_ms: seekMs,
    }
  } catch (err) {
    if (registered) await markMediaDeleted(output.relativePath).catch(() => {})
    fs.rmSync(output.abs, { force: true })
    if (err instanceof OverseasError || err instanceof WorkspaceUsageError) throw err
    throw new OverseasError('FRAME_EXTRACTION_FAILED', (err as Error).message || '原画面抽帧失败', 409)
  }
}
