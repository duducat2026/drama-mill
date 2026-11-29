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
 * U3 SRT 字幕纯函数：buildSrt / parseSrt / fmtTime（HH:MM:SS,mmm）。
 * 产出统一 CRLF（SRT 规范），解析对 BOM/CRLF/LF 与行间空行宽容；多行正文按块合并。
 */

export interface SrtCue {
  seq: number
  startMs: number
  endMs: number
  text: string
}

const TIME_RE = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/

/** 毫秒 → HH:MM:SS,mmm（负值归零；小时允许 >99 不进位截断） */
export function fmtTime(ms: number): string {
  const total = Math.max(0, Math.round(ms))
  const h = Math.floor(total / 3_600_000)
  const m = Math.floor((total % 3_600_000) / 60_000)
  const s = Math.floor((total % 60_000) / 1000)
  const millis = total % 1000
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(millis).padStart(3, '0')}`
}

function parseTime(h: string, m: string, s: string, ms: string): number {
  return Number(h) * 3_600_000 + Number(m) * 60_000 + Number(s) * 1000 + Number(ms.padEnd(3, '0'))
}

/** cues → SRT 文本（CRLF 行尾，块间空行；seq 按入参顺序重排 1..n） */
export function buildSrt(cues: SrtCue[]): string {
  const blocks = cues.map((cue, i) =>
    [String(i + 1), `${fmtTime(cue.startMs)} --> ${fmtTime(cue.endMs)}`, cue.text.trim() || ' '].join('\r\n'))
  return blocks.join('\r\n\r\n') + (blocks.length ? '\r\n' : '')
}

/** SRT 文本 → cues（容忍 BOM/CRLF/LF/多余空行；时间行不合法的块跳过） */
export function parseSrt(raw: string): SrtCue[] {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const cues: SrtCue[] = []
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean)
    if (!lines.length) continue
    const timeIdx = lines.findIndex((l) => TIME_RE.test(l))
    if (timeIdx < 0) continue
    const t = lines[timeIdx].match(TIME_RE)
    if (!t) continue
    cues.push({
      seq: cues.length + 1,
      startMs: parseTime(t[1], t[2], t[3], t[4]),
      endMs: parseTime(t[5], t[6], t[7], t[8]),
      text: lines.slice(timeIdx + 1).join('\n'),
    })
  }
  return cues
}
