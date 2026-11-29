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

// U3 配音/字幕 API（dubAPI 经门面 ~/composables/useApi 汇总导出）
import { api } from './core'

/** 单台词行配音结果（dubStoryboard 同步返回） */
export interface DubLineResult {
  seq: number
  speaker: string
  chars: number
  audioPath: string | null
  durationMs: number | null
  status: 'completed' | 'failed'
  error?: string | null
}

/** 进程内配音任务快照（重启丢失由 subtitles 行状态兜底） */
export interface DubJob {
  status: 'running' | 'done' | 'failed'
  started_at: string
  finished_at?: string
  total_chars?: number
  total_ms?: number
  skipped?: string[]
  error?: string
}

export interface DubProgress {
  job: DubJob | null
  subtitles?: Array<{
    id: number
    storyboard_id: number
    seq: number
    speaker: string
    speaker_kind: string
    text: string
    status: string
    audio_path: string | null
    duration_ms: number | null
    error: string | null
  }>
}

export const dubAPI = {
  /** 整集配音：后台执行立即返回，前端轮询 progress */
  start: (epId: number) => api.post<{ started: boolean; job: DubJob }>(`/episodes/${epId}/dub`),
  progress: (epId: number) => api.get<DubProgress>(`/episodes/${epId}/dub`),
  /** 单镜配音：同步返回逐行结果 */
  dubStoryboard: (epId: number, sbId: number) =>
    api.post<{ storyboardId: number; lines: DubLineResult[]; totalChars: number; totalMs: number; skipped: string[] }>(
      `/episodes/${epId}/dub/storyboard/${sbId}`,
    ),
  /** 导出智能字幕 SRT（含时间轴回写与降级警告） */
  srt: (epId: number) => api.get<{ srt: string; path: string; warnings: string[] }>(`/episodes/${epId}/srt`),
  clear: (epId: number) => api.del<{ removed: number }>(`/episodes/${epId}/dub`),
}
