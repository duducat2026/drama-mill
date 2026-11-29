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
 * U1 创作会话服务 — agent_sessions / agent_messages 读写收口。
 * 归属纪律：所有查询一律带 userId 条件下推 SQL，越权 = 查无此行（路由层回 404），
 * 不给「存在但无权」泄露信号。
 */
import { and, desc, eq, ne } from 'drizzle-orm'
import { db, getInsertId, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { workspacesEnabled } from '../utils/workspace-scope.js'

const DEFAULT_TITLE = '新会话'
const TITLE_MAX = 24

/** 建会话：标题取首条消息前 24 字，空则「新会话」 */
export async function createSession(userId: number, firstMessage?: string, workspaceId?: number): Promise<number> {
  const ts = now()
  const title = (firstMessage || '').trim().slice(0, TITLE_MAX) || DEFAULT_TITLE
  const res = await db.insert(schema.agentSessions).values({
    userId, workspaceId: workspaceId ?? null, title, status: 'active', createdAt: ts, updatedAt: ts,
  })
  return getInsertId(res)
}

function sessionScope(userId: number, workspaceId?: number) {
  return workspaceId && workspacesEnabled()
    ? and(eq(schema.agentSessions.workspaceId, workspaceId), eq(schema.agentSessions.userId, userId))
    : eq(schema.agentSessions.userId, userId)
}

/** 我的会话列表（活跃优先，倒序） */
export async function listSessions(userId: number, workspaceId?: number) {
  const rows = await db.select().from(schema.agentSessions)
    .where(and(sessionScope(userId, workspaceId), ne(schema.agentSessions.status, 'deleted')))
    .orderBy(desc(schema.agentSessions.updatedAt))
    .limit(100)
  return rows.map(s => ({
    id: s.id, title: s.title, status: s.status,
    created_at: s.createdAt, updated_at: s.updatedAt,
  }))
}

/** 归属校验取会话：非本人或已删 = null（路由层统一 404） */
export async function getSessionOwned(userId: number, sessionId: number, workspaceId?: number) {
  if (!sessionId) return null
  const [row] = await db.select().from(schema.agentSessions)
    .where(and(eq(schema.agentSessions.id, sessionId), sessionScope(userId, workspaceId)))
  if (!row || row.status === 'deleted') return null
  return row
}

/** 软删会话：只改 status，消息保留（审计与误删恢复余地） */
export async function softDeleteSession(userId: number, sessionId: number, workspaceId?: number): Promise<boolean> {
  const owned = await getSessionOwned(userId, sessionId, workspaceId)
  if (!owned) return false
  await db.update(schema.agentSessions)
    .set({ status: 'deleted', updatedAt: now() })
    .where(eq(schema.agentSessions.id, owned.id))
  return true
}

/** 重命名会话（标题非空校验由路由层负责） */
export async function renameSession(sessionId: number, title: string): Promise<void> {
  await db.update(schema.agentSessions)
    .set({ title, updatedAt: now() })
    .where(eq(schema.agentSessions.id, sessionId))
}

/** 追加消息；首条 user 消息有机会把「新会话」标题升级为消息前 24 字 */
export async function appendMessage(
  sessionRow: { id: number; title: string; userId: number },
  role: 'user' | 'assistant' | 'system',
  content: string,
  extra: { attachmentsJson?: string; planJson?: string; skillIds?: string; dramaId?: number } = {},
): Promise<number> {
  const ts = now()
  const res = await db.insert(schema.agentMessages).values({
    sessionId: sessionRow.id,
    role,
    content,
    attachmentsJson: extra.attachmentsJson || null,
    planJson: extra.planJson || null,
    skillIds: extra.skillIds || null,
    dramaId: extra.dramaId ?? null,
    createdAt: ts,
  })
  if (role === 'user' && sessionRow.title === DEFAULT_TITLE) {
    const title = content.trim().slice(0, TITLE_MAX) || DEFAULT_TITLE
    await db.update(schema.agentSessions)
      .set({ title, updatedAt: ts })
      .where(eq(schema.agentSessions.id, sessionRow.id))
  } else {
    await db.update(schema.agentSessions)
      .set({ updatedAt: ts })
      .where(eq(schema.agentSessions.id, sessionRow.id))
  }
  return getInsertId(res)
}

/** 消息列表（升序，供前端回放） */
export async function listMessages(userId: number, sessionId: number, workspaceId?: number) {
  const owned = await getSessionOwned(userId, sessionId, workspaceId)
  if (!owned) return null
  const rows = await db.select().from(schema.agentMessages)
    .where(eq(schema.agentMessages.sessionId, owned.id))
    .orderBy(schema.agentMessages.id)
    .limit(500)
  return rows.map(m => ({
    id: m.id, role: m.role, content: m.content || '',
    attachments: safeParse(m.attachmentsJson), plan: safeParse(m.planJson),
    skill_ids: m.skillIds || '', drama_id: m.dramaId, created_at: m.createdAt,
  }))
}

/** 更新 assistant 消息的 plan_json（确认执行后回写状态用） */
export async function updateMessagePlan(messageId: number, plan: unknown): Promise<void> {
  await db.update(schema.agentMessages)
    .set({ planJson: JSON.stringify(plan) })
    .where(eq(schema.agentMessages.id, messageId))
}

/** 取带计划的 assistant 消息（归属链：消息→会话→本人）；无则 null */
export async function getPlanMessage(userId: number, sessionId: number, messageId: number, workspaceId?: number) {
  const owned = await getSessionOwned(userId, sessionId, workspaceId)
  if (!owned) return null
  const [msg] = await db.select().from(schema.agentMessages)
    .where(and(eq(schema.agentMessages.id, messageId), eq(schema.agentMessages.sessionId, owned.id)))
  if (!msg || msg.role !== 'assistant' || !msg.planJson) return null
  return msg
}

/** 执行成功后回写：消息挂 drama_id + 计划尾部合入执行结果（重进会话可回放状态） */
export async function markMessageExecuted(msgId: number, planJson: string, dramaId: number, execution: unknown): Promise<void> {
  await db.update(schema.agentMessages)
    .set({ dramaId, planJson: JSON.stringify({ ...JSON.parse(planJson), _execution: execution }) })
    .where(eq(schema.agentMessages.id, msgId))
}

/** 取会话最近 N 条消息，装配成 Agent.stream 的 messages 入参 */
export async function loadRecentMessages(userId: number, sessionId: number, limit = 20, workspaceId?: number) {
  const owned = await getSessionOwned(userId, sessionId, workspaceId)
  if (!owned) return null
  const rows = await db.select().from(schema.agentMessages)
    .where(eq(schema.agentMessages.sessionId, owned.id))
    .orderBy(desc(schema.agentMessages.id))
    .limit(limit)
  return rows.reverse()
    .filter(m => m.role === 'user' || m.role === 'assistant')
    .map(m => ({ role: m.role as 'user' | 'assistant', content: m.content || '' }))
}

function safeParse(raw: string | null): any {
  if (!raw) return null
  try { return JSON.parse(raw) } catch { return null }
}
