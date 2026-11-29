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

/** 工作室上下文查询、个人工作室自愈与登录/切换 claims。 */
import { and, eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import type { AuthUser } from './auth.js'
import { now } from '../utils/response.js'
import { workspacesEnabled, type WorkspaceContext, type WorkspaceRole } from '../utils/workspace-scope.js'

export interface WorkspaceClaims {
  workspaceId?: number
  membershipVersion?: number
  workspaceIds?: number[]
}

type ContextRow = {
  id: number
  type: string
  name: string
  role: string
  version: number
}

function toContext(row: ContextRow): WorkspaceContext {
  return {
    id: row.id,
    type: row.type === 'personal' ? 'personal' : 'team',
    name: row.name,
    role: row.role as WorkspaceRole,
    membershipVersion: row.version,
  }
}

export async function getOrCreatePersonalWorkspace(user: Pick<AuthUser, 'id' | 'username' | 'nickname'>): Promise<WorkspaceContext> {
  const [existing] = await db.select({
    id: schema.workspaces.id, type: schema.workspaces.type, name: schema.workspaces.name,
    role: schema.workspaceMemberships.role, version: schema.workspaceMemberships.version,
  }).from(schema.workspaces)
    .innerJoin(schema.workspaceMemberships, eq(schema.workspaceMemberships.workspaceId, schema.workspaces.id))
    .where(and(eq(schema.workspaces.personalUserId, user.id), eq(schema.workspaceMemberships.userId, user.id)))
    .limit(1)
  if (existing) return toContext(existing)

  const ts = now()
  await db.insert(schema.workspaces).values({
    type: 'personal', name: `${user.nickname || user.username}的工作室`.slice(0, 128),
    ownerUserId: user.id, personalUserId: user.id, status: 'active', createdAt: ts, updatedAt: ts,
  }).onDuplicateKeyUpdate({ set: { updatedAt: ts } })
  const [created] = await db.select({ id: schema.workspaces.id, name: schema.workspaces.name }).from(schema.workspaces)
    .where(eq(schema.workspaces.personalUserId, user.id)).limit(1)
  await db.insert(schema.workspaceMemberships).values({
    workspaceId: created.id, userId: user.id, role: 'owner', status: 'active', version: 1, createdAt: ts, updatedAt: ts,
  }).onDuplicateKeyUpdate({ set: { role: 'owner', status: 'active', updatedAt: ts } })
  return { id: created.id, type: 'personal', name: created.name, role: 'owner', membershipVersion: 1 }
}

async function findContext(userId: number, workspaceId: number): Promise<WorkspaceContext | null> {
  const [row] = await db.select({
    id: schema.workspaces.id, type: schema.workspaces.type, name: schema.workspaces.name,
    role: schema.workspaceMemberships.role, version: schema.workspaceMemberships.version,
  }).from(schema.workspaces)
    .innerJoin(schema.workspaceMemberships, eq(schema.workspaceMemberships.workspaceId, schema.workspaces.id))
    .where(and(
      eq(schema.workspaces.id, workspaceId), eq(schema.workspaceMemberships.userId, userId),
      eq(schema.workspaceMemberships.status, 'active'), eq(schema.workspaces.status, 'active'),
    )).limit(1)
  return row ? toContext(row) : null
}

export async function getWorkspaceContext(userId: number, workspaceId: number): Promise<WorkspaceContext | null> {
  return findContext(userId, workspaceId)
}

export async function resolveWorkspaceContext(user: AuthUser, claims: WorkspaceClaims): Promise<WorkspaceContext | null> {
  if (!workspacesEnabled()) return getOrCreatePersonalWorkspace(user)
  if (!claims.workspaceId) return getOrCreatePersonalWorkspace(user)
  const context = await findContext(user.id, claims.workspaceId)
  if (!context) return null
  if (claims.membershipVersion !== undefined && claims.membershipVersion !== context.membershipVersion) return null
  return context
}

export async function listUserWorkspaces(userId: number): Promise<WorkspaceContext[]> {
  const rows = await db.select({
    id: schema.workspaces.id, type: schema.workspaces.type, name: schema.workspaces.name,
    role: schema.workspaceMemberships.role, version: schema.workspaceMemberships.version,
  }).from(schema.workspaceMemberships)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.workspaceMemberships.workspaceId))
    .where(and(eq(schema.workspaceMemberships.userId, userId), eq(schema.workspaceMemberships.status, 'active'), eq(schema.workspaces.status, 'active')))
    .orderBy(schema.workspaces.type, schema.workspaces.id)
  return rows.map(toContext)
}

export async function loginWorkspaceClaims(user: Pick<AuthUser, 'id' | 'username' | 'nickname'>): Promise<WorkspaceClaims> {
  if (!workspacesEnabled()) return {}
  const personal = await getOrCreatePersonalWorkspace(user)
  const rows = await listUserWorkspaces(user.id)
  const ids = [...new Set([personal.id, ...rows.map(r => r.id)])]
  return { workspaceId: personal.id, membershipVersion: personal.membershipVersion, workspaceIds: ids }
}

export async function claimsForWorkspace(userId: number, workspaceId: number): Promise<WorkspaceClaims | null> {
  const context = await findContext(userId, workspaceId)
  if (!context) return null
  const rows = await listUserWorkspaces(userId)
  return { workspaceId, membershipVersion: context.membershipVersion, workspaceIds: rows.map(r => r.id) }
}
