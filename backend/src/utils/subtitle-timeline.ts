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
 * U3 集级字幕时间轴纯函数：镜起点 = Σ前镜时长（ffprobe 实测为准），
 * 镜内台词顺序排布；行溢出镜尾不侵入下一镜——截断并记 warn（不静默）。
 * 无实测音频时长时按 4.5 字/秒估算（对齐台词保底时长算法）。
 */
import type { DialogueLine } from './dialogue-parser.js'
import type { SrtCue } from './srt.js'

export type TimelineLine = DialogueLine & {
  audioMs?: number                       // audioMs = 配音实测，缺省按字数估
  sourceSubtitleId?: number              // U5 翻译/目标语音只按源行 ID 关联
  storyboardId?: number
  sourceSeq?: number
}

export interface TimelineClip {
  durationMs: number                       // 该镜视频实测时长（ffprobe）
  lines: TimelineLine[]
}

export interface TimelineResult {
  cues: (SrtCue & {
    clipIndex: number
    truncated: boolean
    sourceSubtitleId?: number
    storyboardId?: number
    sourceSeq?: number
  })[]
  warnings: string[]
}

const CHARS_PER_SEC = 4.5
const LINE_GAP_MS = 80 // 镜内相邻行最小间隙

function lineDurationMs(line: TimelineLine): number {
  if (line.audioMs && line.audioMs > 0) return Math.round(line.audioMs)
  return Math.max(700, Math.round(([...line.text].length / CHARS_PER_SEC) * 1000))
}

/** 拼接各镜台词为集级时间轴（SRT seq 全局连续；截断行保留并标记） */
export function computeEpisodeTimeline(clips: TimelineClip[]): TimelineResult {
  const cues: TimelineResult['cues'] = []
  const warnings: string[] = []
  let clipStart = 0
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i]
    const clipEnd = clipStart + Math.max(0, Math.round(clip.durationMs))
    let cursor = clipStart
    for (const line of clip.lines || []) {
      const dur = lineDurationMs(line)
      let start = cursor
      let end = start + dur
      let truncated = false
      if (end > clipEnd) {
        end = clipEnd
        truncated = true
        warnings.push(`镜头${i + 1}台词超出镜尾 ${dur - (end - start)}ms，已截断：${line.speaker}`)
      }
      if (end - start > 0) {
        cues.push({
          seq: cues.length + 1,
          startMs: start,
          endMs: end,
          text: line.text,
          clipIndex: i,
          truncated,
          sourceSubtitleId: line.sourceSubtitleId,
          storyboardId: line.storyboardId,
          sourceSeq: line.sourceSeq,
        })
      }
      cursor = Math.min(end + LINE_GAP_MS, clipEnd)
    }
    clipStart = clipEnd
  }
  return { cues, warnings }
}
