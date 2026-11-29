/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U4 纯时间轴函数：placement、镜内 cue 重定位与重叠贪心分轨。 */
import { EditError, type EditConfig, type EditMedia, type EditPlacementClip } from './edit-types.js'

export interface EditSubtitleInput {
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

export interface LocalCue {
  row: EditSubtitleInput
  startMs: number
  endMs: number
  truncated: boolean
}

const CHARS_PER_SEC = 4.5
const LINE_GAP_MS = 80

/** 数组顺序即播放顺序；主轨首尾相接，转场不缩短任何片段 target duration。 */
export function buildPlacement(
  config: EditConfig,
  media: Map<number, EditMedia>,
  requirePlacement = true,
): { placement: EditPlacementClip[]; skippedStoryboardIds: number[]; warnings: string[] } {
  const placement: EditPlacementClip[] = []
  const skippedStoryboardIds: number[] = []
  const warnings: string[] = []
  let cursorUs = 0

  for (const clip of config.clips) {
    if (!clip.enabled) continue
    const info = media.get(clip.storyboard_id)
    if (!info?.ready) {
      skippedStoryboardIds.push(clip.storyboard_id)
      warnings.push(`分镜 ${clip.storyboard_id} 无可用视频，已跳过`)
      continue
    }
    const sourceInMs = clip.trim_in_ms
    const sourceOutMs = clip.trim_out_ms ?? info.durationMs
    if (sourceInMs >= info.durationMs || sourceOutMs > info.durationMs || sourceOutMs <= sourceInMs) {
      throw new EditError(400, `分镜 ${clip.storyboard_id} 的 trim 入点/出点超出源视频时长`)
    }
    const durationUs = Math.max(1, Math.round((sourceOutMs - sourceInMs) * 1000 / clip.speed))
    const fadeInUs = Math.min(durationUs, clip.fade_in_ms * 1000)
    const fadeOutUs = Math.min(durationUs, clip.fade_out_ms * 1000)
    if (fadeInUs !== clip.fade_in_ms * 1000 || fadeOutUs !== clip.fade_out_ms * 1000) {
      warnings.push(`分镜 ${clip.storyboard_id} 的淡入/淡出已按单片时长夹紧`)
    }
    placement.push({
      storyboardId: clip.storyboard_id,
      order: placement.length,
      startUs: cursorUs,
      endUs: cursorUs + durationUs,
      durationUs,
      sourceInUs: sourceInMs * 1000,
      sourceOutUs: sourceOutMs * 1000,
      speed: clip.speed,
      volume: clip.volume,
      volumeEnd: clip.volume_end,
      fadeInUs,
      fadeOutUs,
      transitionToNext: clip.transition_to_next,
      transitionUs: clip.transition_ms * 1000,
    })
    cursorUs += durationUs
  }

  for (let i = 0; i < placement.length; i++) {
    const current = placement[i]
    if (i === placement.length - 1) {
      current.transitionToNext = 'none'
      current.transitionUs = 0
      continue
    }
    if (current.transitionToNext === 'none') {
      current.transitionUs = 0
      continue
    }
    const maxUs = Math.min(current.durationUs, placement[i + 1].durationUs)
    const clamped = Math.max(1, Math.min(current.transitionUs, maxUs))
    if (clamped !== current.transitionUs) warnings.push(`分镜 ${current.storyboardId} 的转场时长已按相邻镜头夹紧`)
    current.transitionUs = clamped
  }

  if (requirePlacement && !placement.length) throw new EditError(400, '当前工程没有可渲染镜头，请启用至少一个有视频的分镜')
  return { placement, skippedStoryboardIds, warnings }
}

/** 按镜重建镜内 cue；绝不信任可能已被 SRT 回写为整集绝对值的 start_ms/end_ms。 */
export function buildLocalCues(rows: EditSubtitleInput[], sourceDurationMs: number): LocalCue[] {
  const cues: LocalCue[] = []
  let cursorMs = 0
  for (const row of [...rows].sort((a, b) => a.seq - b.seq || a.id - b.id)) {
    const durationMs = row.durationMs && row.durationMs > 0
      ? Math.round(row.durationMs)
      : Math.max(700, Math.round(([...row.text].length / CHARS_PER_SEC) * 1000))
    const endMs = Math.min(cursorMs + durationMs, sourceDurationMs)
    if (endMs > cursorMs) cues.push({ row, startMs: cursorMs, endMs, truncated: endMs - cursorMs < durationMs })
    cursorMs = Math.min(endMs + LINE_GAP_MS, sourceDurationMs)
  }
  return cues
}

/** 源时间先与 trim 求交，再按 speed 映射到编辑时间；返回微秒与配音文件内 offset。 */
export function mapCueToClip(clip: EditPlacementClip, cue: LocalCue): {
  startUs: number
  endUs: number
  sourceStartUs: number
  sourceEndUs: number
  audioSourceOffsetUs: number
  truncated: boolean
} | null {
  const sourceStartUs = Math.max(cue.startMs * 1000, clip.sourceInUs)
  const sourceEndUs = Math.min(cue.endMs * 1000, clip.sourceOutUs)
  if (sourceEndUs <= sourceStartUs) return null
  const startUs = clip.startUs + Math.round((sourceStartUs - clip.sourceInUs) / clip.speed)
  const endUs = clip.startUs + Math.round((sourceEndUs - clip.sourceInUs) / clip.speed)
  return {
    startUs,
    endUs,
    sourceStartUs,
    sourceEndUs,
    audioSourceOffsetUs: sourceStartUs - cue.startMs * 1000,
    truncated: cue.truncated || sourceStartUs > cue.startMs * 1000 || sourceEndUs < cue.endMs * 1000,
  }
}

/** 同轨不重叠：按开始时间排序，优先放入最早结束且已兼容的轨道。 */
export function assignOverlapTracks<T extends { startUs: number; endUs: number }>(items: T[]): { item: T; track: number }[] {
  const trackEnds: number[] = []
  return [...items].sort((a, b) => a.startUs - b.startUs || a.endUs - b.endUs).map(item => {
    let track = trackEnds.findIndex(end => end <= item.startUs)
    if (track < 0) track = trackEnds.length
    trackEnds[track] = item.endUs
    return { item, track }
  })
}
