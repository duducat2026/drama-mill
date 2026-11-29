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
 * U1 会话 CRUD 子路由：列表/新建/详情/软删/改名。
 * 归属校验全部下沉 director-session 服务——非本人一律 404，不区分「无权」。
 */
import { Hono } from 'hono'
import { success, created, badRequest, notFound } from '../utils/response.js'
import {
  createSession, listSessions, getSessionOwned, softDeleteSession, listMessages, renameSession,
} from '../services/director-session.js'

const app = new Hono()

// GET /agent-chat/sessions — 我的会话列表
app.get('/sessions', async (c) => {
  const user = c.get('user')
  return success(c, await listSessions(user.id, c.get('workspace').id))
})

// POST /agent-chat/sessions — 新建会话（可带首条消息定标题）
app.post('/sessions', async (c) => {
  const user = c.get('user')
  const body = await c.req.json().catch(() => ({}))
  const firstMessage = typeof body.message === 'string' ? body.message.slice(0, 200) : ''
  const id = await createSession(user.id, firstMessage, c.get('workspace').id)
  return created(c, { id, title: firstMessage.slice(0, 24) || '新会话', status: 'active' })
})

// GET /agent-chat/sessions/:id — 会话详情（含消息回放）
app.get('/sessions/:id', async (c) => {
  const user = c.get('user')
  const owned = await getSessionOwned(user.id, Number(c.req.param('id')), c.get('workspace').id)
  if (!owned) return notFound(c, '会话不存在')
  return success(c, {
    id: owned.id, title: owned.title, status: owned.status,
    created_at: owned.createdAt, updated_at: owned.updatedAt,
    messages: await listMessages(user.id, owned.id, c.get('workspace').id),
  })
})

// PATCH /agent-chat/sessions/:id — 改名
app.patch('/sessions/:id', async (c) => {
  const user = c.get('user')
  const owned = await getSessionOwned(user.id, Number(c.req.param('id')), c.get('workspace').id)
  if (!owned) return notFound(c, '会话不存在')
  const body = await c.req.json().catch(() => ({}))
  const title = String(body.title || '').trim().slice(0, 120)
  if (!title) return badRequest(c, 'title is required')
  await renameSession(owned.id, title)
  return success(c, { id: owned.id, title })
})

// DELETE /agent-chat/sessions/:id — 软删（status=deleted，消息保留）
app.delete('/sessions/:id', async (c) => {
  const user = c.get('user')
  const ok = await softDeleteSession(user.id, Number(c.req.param('id')), c.get('workspace').id)
  if (!ok) return notFound(c, '会话不存在')
  return success(c, { deleted: true })
})

export default app
