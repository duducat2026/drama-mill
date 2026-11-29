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

/** 工作室创建、成员角色、Owner 转让与解散；权限变化均实时递增版本。 */
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { db, getInsertId, schema } from '../db/index.js'
import type { AuthUser } from './auth.js'
import { now } from '../utils/response.js'
import { isWorkspaceManager, type ProjectActor, type WorkspaceContext, type WorkspaceRole } from '../utils/workspace-scope.js'

export class WorkspaceError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const MANAGED_ROLES = new Set<WorkspaceRole>(['admin', 'member'])

export function requireWorkspaceManager(workspace: WorkspaceContext) {
  if (workspace.type !== 'team') throw new WorkspaceError(403, '个人工作室不支持团队管理')
  if (!isWorkspaceManager(workspace.role)) throw new WorkspaceError(403, '需要工作室管理员权限')
}

export function requireWorkspaceOwner(workspace: WorkspaceContext) {
  requireWorkspaceManager(workspace)
  if (workspace.role !== 'owner') throw new WorkspaceError(403, '需要工作室所有者权限')
}

export async function createTeamWorkspace(user: AuthUser, name: string) {
  const cleanName = name.trim().slice(0, 128)
  if (!cleanName) throw new WorkspaceError(400, '工作室名称不能为空')
  const ts = now()
  return db.transaction(async (tx) => {
    const result = await tx.insert(schema.workspaces).values({
      type: 'team', name: cleanName, ownerUserId: user.id, status: 'active', createdAt: ts, updatedAt: ts,
    })
    const workspaceId = getInsertId(result)
    await tx.insert(schema.workspaceMemberships).values({
      workspaceId, userId: user.id, role: 'owner', status: 'active', version: 1, createdAt: ts, updatedAt: ts,
    })
    return { id: workspaceId, type: 'team' as const, name: cleanName, role: 'owner' as const, membershipVersion: 1 }
  })
}

export async function listWorkspaceMembers(workspaceId: number) {
  return db.select({
    user_id: schema.workspaceMemberships.userId,
    username: schema.users.username,
    nickname: schema.users.nickname,
    role: schema.workspaceMemberships.role,
    status: schema.workspaceMemberships.status,
    version: schema.workspaceMemberships.version,
    invited_by: schema.workspaceMemberships.invitedBy,
    created_at: schema.workspaceMemberships.createdAt,
    updated_at: schema.workspaceMemberships.updatedAt,
  }).from(schema.workspaceMemberships)
    .innerJoin(schema.users, eq(schema.users.id, schema.workspaceMemberships.userId))
    .where(eq(schema.workspaceMemberships.workspaceId, workspaceId))
    .orderBy(schema.workspaceMemberships.createdAt, schema.workspaceMemberships.id)
}

type DbExecutor = Pick<typeof db, 'select' | 'insert' | 'update'>

async function activeMember(tx: DbExecutor, workspaceId: number, userId: number) {
  const [member] = await tx.select().from(schema.workspaceMemberships).where(and(
    eq(schema.workspaceMemberships.workspaceId, workspaceId),
    eq(schema.workspaceMemberships.userId, userId),
    eq(schema.workspaceMemberships.status, 'active'),
  )).limit(1)
  return member
}

async function revokeProjectGrants(tx: DbExecutor, workspaceId: number, userId: number) {
  const grants = await tx.select({ dramaId: schema.projectGrants.dramaId }).from(schema.projectGrants).where(and(
    eq(schema.projectGrants.workspaceId, workspaceId),
    eq(schema.projectGrants.granteeUserId, userId),
    isNull(schema.projectGrants.revokedAt),
  ))
  if (!grants.length) return
  const dramaIds = grants.map(g => g.dramaId)
  await tx.update(schema.projectGrants).set({ revokedAt: now(), updatedAt: now() })
    .where(and(eq(schema.projectGrants.workspaceId, workspaceId), eq(schema.projectGrants.granteeUserId, userId), isNull(schema.projectGrants.revokedAt)))
  await tx.update(schema.dramas).set({ accessVersion: sql`access_version + 1`, updatedAt: now() })
    .where(inArray(schema.dramas.id, dramaIds))
}

export async function updateMemberRole(actor: ProjectActor, targetUserId: number, role: WorkspaceRole) {
  requireWorkspaceManager(actor.workspace!)
  if (!MANAGED_ROLES.has(role)) throw new WorkspaceError(400, '角色只能是 admin 或 member')
  if (targetUserId === actor.user.id) throw new WorkspaceError(400, '不能修改自己的角色')
  return db.transaction(async (tx) => {
    const member = await activeMember(tx, actor.workspace!.id, targetUserId)
    if (!member) throw new WorkspaceError(404, '成员不存在')
    if (member.role === 'owner') throw new WorkspaceError(403, '不能修改所有者角色')
    await tx.update(schema.workspaceMemberships).set({
      role, version: sql`version + 1`, updatedAt: now(),
    }).where(eq(schema.workspaceMemberships.id, member.id))
    return { user_id: targetUserId, role, version: member.version + 1 }
  })
}

export async function removeMember(actor: ProjectActor, targetUserId: number) {
  requireWorkspaceManager(actor.workspace!)
  if (targetUserId === actor.user.id) throw new WorkspaceError(400, '不能移除自己')
  return db.transaction(async (tx) => {
    const member = await activeMember(tx, actor.workspace!.id, targetUserId)
    if (!member) throw new WorkspaceError(404, '成员不存在')
    if (member.role === 'owner') throw new WorkspaceError(403, '不能移除所有者')
    await tx.update(schema.workspaceMemberships).set({
      status: 'removed', version: sql`version + 1`, updatedAt: now(),
    }).where(eq(schema.workspaceMemberships.id, member.id))
    await revokeProjectGrants(tx, actor.workspace!.id, targetUserId)
    return { user_id: targetUserId, removed: true }
  })
}

export async function transferOwnership(actor: ProjectActor, targetUserId: number) {
  requireWorkspaceOwner(actor.workspace!)
  if (targetUserId === actor.user.id) throw new WorkspaceError(400, '不能转让给自己')
  return db.transaction(async (tx) => {
    const [workspace] = await tx.select().from(schema.workspaces)
      .where(and(eq(schema.workspaces.id, actor.workspace!.id), eq(schema.workspaces.status, 'active'), isNull(schema.workspaces.deletedAt)))
      .limit(1).for('update')
    if (!workspace || workspace.ownerUserId !== actor.user.id) throw new WorkspaceError(403, '工作室所有权已变化')
    const target = await activeMember(tx, workspace.id, targetUserId)
    if (!target) throw new WorkspaceError(404, '目标成员不存在')
    const ts = now()
    await tx.update(schema.workspaces).set({ ownerUserId: targetUserId, updatedAt: ts }).where(eq(schema.workspaces.id, workspace.id))
    await tx.update(schema.workspaceMemberships).set({ role: 'admin', version: sql`version + 1`, updatedAt: ts })
      .where(and(eq(schema.workspaceMemberships.workspaceId, workspace.id), eq(schema.workspaceMemberships.userId, actor.user.id)))
    await tx.update(schema.workspaceMemberships).set({ role: 'owner', version: sql`version + 1`, updatedAt: ts })
      .where(eq(schema.workspaceMemberships.id, target.id))
    return { owner_user_id: targetUserId, previous_owner_user_id: actor.user.id }
  })
}

export async function updateWorkspaceSettings(actor: ProjectActor, input: { name?: unknown; storageQuotaBytes?: unknown; monthlyCostBudgetCny?: unknown }) {
  const updates: Record<string, unknown> = { updatedAt: now() }
  if (input.name !== undefined) {
    const name = String(input.name).trim().slice(0, 128)
    if (!name) throw new WorkspaceError(400, '工作室名称不能为空')
    updates.name = name
  }
  if (actor.workspace!.type === 'personal') {
    if (actor.workspace!.role !== 'owner') throw new WorkspaceError(403, '需要工作室所有者权限')
    if (input.storageQuotaBytes !== undefined || input.monthlyCostBudgetCny !== undefined) {
      throw new WorkspaceError(400, '个人工作室不支持团队配额设置')
    }
  } else {
    requireWorkspaceManager(actor.workspace!)
    if (input.storageQuotaBytes !== undefined) updates.storageQuotaBytes = input.storageQuotaBytes
    if (input.monthlyCostBudgetCny !== undefined) updates.monthlyCostBudgetCny = input.monthlyCostBudgetCny
  }
  await db.update(schema.workspaces).set(updates).where(eq(schema.workspaces.id, actor.workspace!.id))
  return updates
}

export async function disbandWorkspace(actor: ProjectActor) {
  requireWorkspaceOwner(actor.workspace!)
  return db.transaction(async (tx) => {
    const ts = now()
    await tx.update(schema.workspaces).set({ status: 'deleted', deletedAt: ts, updatedAt: ts })
      .where(and(eq(schema.workspaces.id, actor.workspace!.id), eq(schema.workspaces.ownerUserId, actor.user.id)))
    await tx.update(schema.workspaceMemberships).set({ status: 'removed', version: sql`version + 1`, updatedAt: ts })
      .where(eq(schema.workspaceMemberships.workspaceId, actor.workspace!.id))
    await tx.update(schema.workspaceInvites).set({ revokedAt: ts })
      .where(and(eq(schema.workspaceInvites.workspaceId, actor.workspace!.id), isNull(schema.workspaceInvites.revokedAt)))
    await tx.update(schema.projectGrants).set({ revokedAt: ts, updatedAt: ts })
      .where(and(eq(schema.projectGrants.workspaceId, actor.workspace!.id), isNull(schema.projectGrants.revokedAt)))
    return { disbanded: true }
  })
}
