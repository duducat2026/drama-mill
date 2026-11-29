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

/** 团队工作室邀请：7 天一次性链接，接受时复核目标与实时成员状态。 */
import { and, eq, isNull, sql } from 'drizzle-orm'
import { db, getInsertId, schema } from '../db/index.js'
import type { AuthUser } from './auth.js'
import { now } from '../utils/response.js'
import type { ProjectActor, WorkspaceContext, WorkspaceRole } from '../utils/workspace-scope.js'
import { createInviteToken, hashInviteToken, INVITE_TTL_MS, isInviteExpired } from '../utils/workspace-tokens.js'
import { requireWorkspaceManager, WorkspaceError } from './workspace-memberships.js'

const INVITE_ROLES = new Set<WorkspaceRole>(['admin', 'member'])

export async function createWorkspaceInvite(actor: ProjectActor, input: { email?: unknown; username?: unknown; role?: unknown }) {
  requireWorkspaceManager(actor.workspace!)
  const role = (input.role || 'member') as WorkspaceRole
  if (!INVITE_ROLES.has(role)) throw new WorkspaceError(400, '邀请角色只能是 admin 或 member')
  const email = input.email == null ? '' : String(input.email).trim().toLowerCase().slice(0, 255)
  const username = input.username == null ? '' : String(input.username).trim().slice(0, 64)
  if (!email && !username) throw new WorkspaceError(400, '请填写邮箱或用户名')

  if (username) {
    const [target] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.username, username)).limit(1)
    if (!target) throw new WorkspaceError(404, '用户名不存在')
    const [membership] = await db.select({ id: schema.workspaceMemberships.id }).from(schema.workspaceMemberships).where(and(
      eq(schema.workspaceMemberships.workspaceId, actor.workspace!.id),
      eq(schema.workspaceMemberships.userId, target.id),
      eq(schema.workspaceMemberships.status, 'active'),
    )).limit(1)
    if (membership) throw new WorkspaceError(409, '该用户已是工作室成员')
  }

  const token = createInviteToken()
  const ts = now()
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS).toISOString()
  const result = await db.insert(schema.workspaceInvites).values({
    workspaceId: actor.workspace!.id,
    inviterUserId: actor.user.id,
    email: email || null,
    username: username || null,
    role,
    tokenHash: hashInviteToken(token),
    expiresAt,
    createdAt: ts,
  })
  return {
    id: getInsertId(result),
    workspace_id: actor.workspace!.id,
    email: email || null,
    username: username || null,
    role,
    expires_at: expiresAt,
    token,
  }
}

export async function listWorkspaceInvites(actor: ProjectActor) {
  requireWorkspaceManager(actor.workspace!)
  return db.select({
    id: schema.workspaceInvites.id,
    workspace_id: schema.workspaceInvites.workspaceId,
    inviter_user_id: schema.workspaceInvites.inviterUserId,
    inviter_username: schema.users.username,
    email: schema.workspaceInvites.email,
    username: schema.workspaceInvites.username,
    role: schema.workspaceInvites.role,
    expires_at: schema.workspaceInvites.expiresAt,
    accepted_at: schema.workspaceInvites.acceptedAt,
    revoked_at: schema.workspaceInvites.revokedAt,
    created_at: schema.workspaceInvites.createdAt,
  }).from(schema.workspaceInvites)
    .innerJoin(schema.users, eq(schema.users.id, schema.workspaceInvites.inviterUserId))
    .where(eq(schema.workspaceInvites.workspaceId, actor.workspace!.id))
    .orderBy(schema.workspaceInvites.createdAt)
}

export async function revokeWorkspaceInvite(actor: ProjectActor, inviteId: number) {
  requireWorkspaceManager(actor.workspace!)
  const result = await db.update(schema.workspaceInvites).set({ revokedAt: now() })
    .where(and(eq(schema.workspaceInvites.id, inviteId), eq(schema.workspaceInvites.workspaceId, actor.workspace!.id), isNull(schema.workspaceInvites.revokedAt)))
  if (!result[0]?.affectedRows) throw new WorkspaceError(404, '邀请不存在')
  return { id: inviteId, revoked: true }
}

type DbExecutor = Pick<typeof db, 'select' | 'insert' | 'update'>

async function inviteContext(tx: DbExecutor, token: string) {
  const [row] = await tx.select({
    id: schema.workspaceInvites.id,
    workspaceId: schema.workspaceInvites.workspaceId,
    workspaceName: schema.workspaces.name,
    workspaceType: schema.workspaces.type,
    workspaceStatus: schema.workspaces.status,
    username: schema.workspaceInvites.username,
    role: schema.workspaceInvites.role,
    expiresAt: schema.workspaceInvites.expiresAt,
    acceptedAt: schema.workspaceInvites.acceptedAt,
    revokedAt: schema.workspaceInvites.revokedAt,
  }).from(schema.workspaceInvites)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.workspaceInvites.workspaceId))
    .where(and(eq(schema.workspaceInvites.tokenHash, hashInviteToken(token)), isNull(schema.workspaces.deletedAt)))
    .limit(1).for('update')
  if (!row || row.acceptedAt || row.revokedAt || isInviteExpired(row.expiresAt) || row.workspaceStatus !== 'active' || row.workspaceType !== 'team') {
    throw new WorkspaceError(404, '邀请不存在或已失效')
  }
  return row
}

export async function previewWorkspaceInvite(token: string) {
  const row = await db.select({
    workspace_id: schema.workspaceInvites.workspaceId,
    workspace_name: schema.workspaces.name,
    role: schema.workspaceInvites.role,
    username: schema.workspaceInvites.username,
    expires_at: schema.workspaceInvites.expiresAt,
  }).from(schema.workspaceInvites)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.workspaceInvites.workspaceId))
    .where(and(eq(schema.workspaceInvites.tokenHash, hashInviteToken(token)), isNull(schema.workspaceInvites.acceptedAt), isNull(schema.workspaceInvites.revokedAt), isNull(schema.workspaces.deletedAt), eq(schema.workspaces.status, 'active')))
    .limit(1)
  if (!row[0] || isInviteExpired(row[0].expires_at)) throw new WorkspaceError(404, '邀请不存在或已失效')
  return row[0]
}

export async function acceptWorkspaceInvite(user: AuthUser, token: string): Promise<{ workspace: WorkspaceContext; already_member: boolean }> {
  return db.transaction(async (tx) => {
    const invite = await inviteContext(tx, token)
    if (invite.username && invite.username !== user.username) throw new WorkspaceError(403, '邀请与当前账号不匹配')
    const [membership] = await tx.select().from(schema.workspaceMemberships).where(and(
      eq(schema.workspaceMemberships.workspaceId, invite.workspaceId),
      eq(schema.workspaceMemberships.userId, user.id),
    )).limit(1).for('update')
    if (membership?.status === 'active') {
      await tx.update(schema.workspaceInvites).set({ acceptedAt: now() }).where(eq(schema.workspaceInvites.id, invite.id))
      return {
        workspace: { id: invite.workspaceId, type: 'team', name: invite.workspaceName, role: membership.role as WorkspaceRole, membershipVersion: membership.version },
        already_member: true,
      }
    }
    const ts = now()
    await tx.insert(schema.workspaceMemberships).values({
      workspaceId: invite.workspaceId, userId: user.id, role: invite.role as WorkspaceRole,
      status: 'active', version: 1, invitedBy: null, createdAt: ts, updatedAt: ts,
    }).onDuplicateKeyUpdate({ set: {
      role: invite.role as WorkspaceRole, status: 'active', version: sql`version + 1`, updatedAt: ts,
    } })
    await tx.update(schema.workspaceInvites).set({ acceptedAt: ts }).where(eq(schema.workspaceInvites.id, invite.id))
    return {
      workspace: { id: invite.workspaceId, type: 'team', name: invite.workspaceName, role: invite.role as WorkspaceRole, membershipVersion: membership ? membership.version + 1 : 1 },
      already_member: false,
    }
  })
}
