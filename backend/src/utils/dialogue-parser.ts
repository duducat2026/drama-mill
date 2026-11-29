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
 * U3 台词解析纯函数：storyboards.description → 台词行序列。
 * 语法对齐 prompts-defaults 硬约束「角色名说：「台词」」「旁白：内容」，
 * 并宽容四类变体：说：「…」/ 说："…" / 旁白：… / （画外音）…；
 * 【镜头N】子镜头序号随位置保留，供时间轴按镜归组；不静默吞解析失败的镜（调用方按 [] 判 skipped）。
 */

export interface DialogueLine {
  speaker: string                 // 角色名 / 「旁白」
  speakerKind: 'role' | 'narrator'
  text: string
  shotIndex: number               // 所属【镜头N】的 N；未标记 = 0
}

const SHOT_MARK_RE = /【镜头(\d+)】/g
// 角色台词：名+说+冒号+成对引号（中文「」/英文弯引号/直引号三档）
const ROLE_LINE_RE = /([\u4e00-\u9fa5A-Za-z0-9·_]{1,20})\s*说\s*[:：]\s*[「“"]([^「」“”"\n]{1,300})[」”"]/g
// 旁白/画外音：标记+冒号+正文，行至下一镜头标记或换行为止
const NARRATOR_RE = /(?:旁白|画外音)\s*[:：]\s*([^\n【]{1,300})/g

/** 匹配位置之前的最近【镜头N】序号；无标记返回 0 */
function shotIndexAt(text: string, pos: number): number {
  let idx = 0
  SHOT_MARK_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = SHOT_MARK_RE.exec(text)) && m.index < pos) idx = Number(m[1])
  return idx
}

/** description → 台词行（按出现次序）；空/无台词返回 [] */
export function parseDialogue(description: string | null | undefined): DialogueLine[] {
  const src = (description || '').trim()
  if (!src) return []
  const lines: (DialogueLine & { pos: number })[] = []

  ROLE_LINE_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = ROLE_LINE_RE.exec(src))) {
    const text = m[2].trim()
    if (text) lines.push({ speaker: m[1].trim(), speakerKind: 'role', text, shotIndex: shotIndexAt(src, m.index), pos: m.index })
  }

  NARRATOR_RE.lastIndex = 0
  while ((m = NARRATOR_RE.exec(src))) {
    let text = m[1].trim()
    // 同行混排时旁白不吞后续角色台词：遇到「××说：」即截
    const cut = text.search(/([\u4e00-\u9fa5A-Za-z0-9·_]{1,20})\s*说\s*[:：]/)
    if (cut > 0) text = text.slice(0, cut).trim()
    if (text) lines.push({ speaker: '旁白', speakerKind: 'narrator', text, shotIndex: shotIndexAt(src, m.index), pos: m.index })
  }

  // 按原文起点排序保持出现次序（同起点罕见：角色台词优先）
  lines.sort((a, b) => a.pos - b.pos || (a.speakerKind === 'role' ? -1 : 1))
  return lines.map(({ pos: _pos, ...line }) => line)
}

/** 台词净字符数（计费口径）：只算正文，不含角色名与标点剥离 */
export function dialogueCharCount(lines: DialogueLine[]): number {
  return lines.reduce((sum, l) => sum + [...l.text].length, 0)
}
