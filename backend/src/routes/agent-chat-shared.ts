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
 * U1 agent-chat 子路由共享工具：frontmatter 轻解析、技能正文读取、plan 块提取。
 * 单独成文件是为切断主薄壳与 stream 子路由的循环 import（两者都要用这些函数）。
 */
import fs from 'fs'
import path from 'path'
import { SKILLS_ROOT } from '../agents/skills.js'

/** 极简 frontmatter 解析：仅 key: value 平面键值，够用即止 */
export function parseFrontmatter(raw: string): Record<string, string> {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!m) return {}
  const out: Record<string, string> = {}
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':')
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, '')
  }
  return out
}

/** 读某技能的 SKILL.md 正文（去 frontmatter）；id 形如 director/short-drama-hook */
export function readSkillBody(skillId: string): string {
  const safe = skillId.replace(/\.\./g, '').replace(/^\/+/, '')
  const file = path.join(SKILLS_ROOT, safe, 'SKILL.md')
  if (!file.startsWith(SKILLS_ROOT) || !fs.existsSync(file)) return ''
  const raw = fs.readFileSync(file, 'utf-8')
  return raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim()
}

/** 从 assistant 全文提取 ```plan 围栏块 JSON；解析失败返回 null（不强出 plan） */
export function extractPlan(text: string): any {
  const m = text.match(/```plan\s*\r?\n([\s\S]*?)```/)
  if (!m) return null
  try {
    const obj = JSON.parse(m[1])
    return obj && typeof obj === 'object' ? obj : null
  } catch { return null }
}
