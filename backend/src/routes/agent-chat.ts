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
 * U1 对话式创作入口主路由（薄壳）：挂 sessions / stream / execute 子路由，
 * 并就地实现 GET /skills 技能目录——frontmatter 自研轻解析（Mastra metadata
 * 不透出 category/visibility，不依赖它）。
 */
import fs from 'fs'
import path from 'path'
import { Hono } from 'hono'
import { success, badRequest } from '../utils/response.js'
import { SKILLS_ROOT } from '../agents/skills.js'
import { saveUploadedFile } from '../utils/storage-write.js'
import { registerMediaFile } from '../services/media-registry.js'
import { ensureWorkspaceCapacityFor } from '../services/workspace-quota.js'
import { parseFrontmatter } from './agent-chat-shared.js'
import agentChatSessions from './agent-chat-sessions.js'
import agentChatStream from './agent-chat-stream.js'
import agentChatExecute from './agent-chat-execute.js'

const app = new Hono()

app.route('/', agentChatSessions)
app.route('/', agentChatStream)
app.route('/', agentChatExecute)

const DOC_EXT = new Set(['.txt', '.md', '.docx'])

/** POST /agent-chat/upload — 会话附件落 uploads/ 并回相对路径（plan.novel.upload_path 专用，
 *  不复用 /upload/document：它只回正文不回路径，且留档目录不同） */
app.post('/upload', async (c) => {
  const body = await c.req.parseBody()
  const file = body['file']
  if (!file || !(file instanceof File)) return badRequest(c, 'file is required')
  const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
  if (!DOC_EXT.has(ext)) return badRequest(c, '仅支持 .txt / .md / .docx 附件')
  if (file.size > 10 * 1024 * 1024) return badRequest(c, '附件不能超过 10MB')
  const buffer = await file.arrayBuffer()
  await ensureWorkspaceCapacityFor({
    userId: c.get('user').id, workspaceId: c.get('workspace')?.id,
  }, buffer.byteLength)
  const relPath = await saveUploadedFile(buffer, 'uploads', file.name, String(c.get('user').id))
  await registerMediaFile(relPath, { userId: c.get('user').id, workspaceId: c.get('workspace')?.id })
  return success(c, { path: relPath, name: file.name, size: file.size, kind: 'novel_file' })
})

/** GET /agent-chat/skills — slash 弹层数据源：目录即技能（含 SKILL.md 的目录） */
app.get('/skills', async (c) => {
  const user = c.get('user')
  const list = scanSkillCatalog().filter(s => s.visibility !== 'admin' || user.role === 'admin')
  return success(c, list)
})

export interface SkillCatalogEntry {
  id: string
  name: string
  description: string
  category: string
  visibility: string
}

/** 深度扫 SKILLS_ROOT：目录内含 SKILL.md 即一个技能，id 用相对路径（director/xxx） */
function scanSkillCatalog(): SkillCatalogEntry[] {
  const out: SkillCatalogEntry[] = []
  const dive = (absDir: string, rel: string) => {
    if (!fs.existsSync(absDir)) return
    for (const ent of fs.readdirSync(absDir, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue
      const abs = path.join(absDir, ent.name)
      const relPath = rel ? `${rel}/${ent.name}` : ent.name
      if (fs.existsSync(path.join(abs, 'SKILL.md'))) {
        const fm = parseFrontmatter(fs.readFileSync(path.join(abs, 'SKILL.md'), 'utf-8'))
        out.push({
          id: relPath,
          name: fm.name || ent.name,
          description: fm.description || '',
          category: fm.category || '未分类',
          visibility: fm.visibility || 'user',
        })
      }
      dive(abs, relPath)
    }
  }
  dive(SKILLS_ROOT, '')
  // director 会话页只展示创作导演前缀的技能（其余 Agent 的技能不进 slash 弹层）
  return out.filter(s => s.id.startsWith('director/'))
}

/** 极简 frontmatter 解析与技能正文读取在 agent-chat-shared.ts（切断与 stream 的循环 import） */

export default app
