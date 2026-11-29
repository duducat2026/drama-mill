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

/** 工作室列表、创建、切换、设置、Owner 转让与解散。 */
import { Hono } from 'hono'
import { eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { getUserById, signToken, verifyPassword } from '../services/auth.js'
import { toSnakeCase } from '../utils/transform.js'
import { badRequest, created, notFound, success } from '../utils/response.js'
import { projectActor, workspacesEnabled } from '../utils/workspace-scope.js'
import { claimsForWorkspace, getOrCreatePersonalWorkspace, listUserWorkspaces, loginWorkspaceClaims } from '../services/workspace-context.js'
import {
  createTeamWorkspace, disbandWorkspace, transferOwnership, updateWorkspaceSettings, WorkspaceError,
} from '../services/workspace-memberships.js'

const app = new Hono()

function requireEnabled() {
  if (!workspacesEnabled()) throw new WorkspaceError(403, '工作室功能尚未启用')
}

app.get('/', async (c) => {
  const user = c.get('user')
  const items = await listUserWorkspaces(user.id)
  return success(c, { items, current_workspace_id: c.get('workspace').id, enabled: workspacesEnabled() })
})

app.post('/', async (c) => {
  requireEnabled()
  const body = await c.req.json().catch(() => ({}))
  const workspace = await createTeamWorkspace(c.get('user'), String(body.name || ''))
  const claims = await claimsForWorkspace(c.get('user').id, workspace.id)
  if (!claims) throw new WorkspaceError(403, '工作室创建失败，请重新登录')
  const workspaces = await listUserWorkspaces(c.get('user').id)
  return created(c, { workspace, workspaces, token: signToken({ ...c.get('user'), ...claims }) })
})

app.get('/current', async (c) => {
  const workspace = c.get('workspace')
  const [row] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, workspace.id)).limit(1)
  if (!row) return notFound(c, '工作室不存在')
  return success(c, { ...toSnakeCase(row), role: workspace.role, membership_version: workspace.membershipVersion })
})

app.post('/switch', async (c) => {
  requireEnabled()
  const user = c.get('user')
  const body = await c.req.json().catch(() => ({}))
  const workspaceId = Number(body.workspace_id)
  if (!Number.isInteger(workspaceId) || workspaceId <= 0) return badRequest(c, 'workspace_id 无效')
  if (!user.workspaceIds?.includes(workspaceId)) return notFound(c, '工作室不存在或无权切换')
  const claims = await claimsForWorkspace(user.id, workspaceId)
  if (!claims) return notFound(c, '工作室不存在或无权切换')
  const token = signToken({ ...user, ...claims })
  const workspaces = await listUserWorkspaces(user.id)
  const workspace = workspaces.find(item => item.id === workspaceId)!
  return success(c, { token, workspace })
})

app.put('/current', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const hasQuota = Object.prototype.hasOwnProperty.call(body, 'storage_quota_bytes')
  const hasBudget = Object.prototype.hasOwnProperty.call(body, 'monthly_cost_budget_cny')
  const quota = body.storage_quota_bytes
  const budget = body.monthly_cost_budget_cny
  if (hasQuota && quota != null && (!Number.isInteger(Number(quota)) || Number(quota) < 0)) return badRequest(c, '存储配额必须是非负整数或 null')
  if (hasBudget && budget != null && (!Number.isFinite(Number(budget)) || Number(budget) < 0)) return badRequest(c, '成本上限必须是非负数字或 null')
  await updateWorkspaceSettings(projectActor(c), {
    name: body.name,
    storageQuotaBytes: hasQuota ? (quota == null ? null : Number(quota)) : undefined,
    monthlyCostBudgetCny: hasBudget ? (budget == null ? null : Number(budget)) : undefined,
  })
  return success(c, { updated: true })
})

async function verifyWorkspaceAction(c: any, body: any) {
  const user = c.get('user')
  const workspace = c.get('workspace')
  const password = String(body?.password || '')
  if (!password) throw new WorkspaceError(400, '请填写当前密码')
  const row = await getUserById(user.id)
  if (!row || !verifyPassword(password, row.passwordHash)) throw new WorkspaceError(400, '当前密码不正确')
  if (String(body?.workspace_name || '').trim() !== workspace.name) throw new WorkspaceError(400, '工作室名称不匹配')
  return { user, workspace }
}

app.post('/transfer-owner', async (c) => {
  requireEnabled()
  const body = await c.req.json().catch(() => ({}))
  const { user } = await verifyWorkspaceAction(c, body)
  const targetUserId = Number(body.target_user_id)
  if (!Number.isInteger(targetUserId) || targetUserId <= 0) return badRequest(c, 'target_user_id 无效')
  await transferOwnership(projectActor(c), targetUserId)
  const claims = await claimsForWorkspace(user.id, c.get('workspace').id)
  if (!claims) throw new WorkspaceError(403, '转让后权限已变化，请重新登录')
  return success(c, { transferred: true, token: signToken({ ...user, ...claims }) })
})

app.delete('/current', async (c) => {
  requireEnabled()
  const body = await c.req.json().catch(() => ({}))
  const { user } = await verifyWorkspaceAction(c, body)
  await disbandWorkspace(projectActor(c))
  const personal = await getOrCreatePersonalWorkspace(user)
  const claims = await loginWorkspaceClaims(user)
  return success(c, { disbanded: true, token: signToken({ ...user, ...claims }), workspace: personal })
})

export default app
