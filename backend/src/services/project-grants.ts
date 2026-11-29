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

/** 项目三能力授权 CRUD；只允许项目管理者授予当前工作室的普通成员。 */
import { and, eq, isNull } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { normalizeCapabilities, type ProjectActor } from '../utils/workspace-scope.js'
import { bumpProjectAccessVersion, getProjectForActor } from './project-access.js'
import { WorkspaceError } from './workspace-memberships.js'

async function targetMember(actor: ProjectActor, userId: number) {
  const [member] = await db.select({
    userId: schema.workspaceMemberships.userId,
    role: schema.workspaceMemberships.role,
  }).from(schema.workspaceMemberships).where(and(
    eq(schema.workspaceMemberships.workspaceId, actor.workspace!.id),
    eq(schema.workspaceMemberships.userId, userId),
    eq(schema.workspaceMemberships.status, 'active'),
  )).limit(1)
  if (!member) throw new WorkspaceError(404, '目标成员不存在')
  if (member.role !== 'member') throw new WorkspaceError(400, 'owner/admin 默认拥有全部项目权限')
  return member
}

export async function listProjectGrants(actor: ProjectActor, dramaId: number) {
  await getProjectForActor(actor, dramaId, 'manage')
  return db.select({
    id: schema.projectGrants.id,
    workspace_id: schema.projectGrants.workspaceId,
    drama_id: schema.projectGrants.dramaId,
    user_id: schema.projectGrants.granteeUserId,
    username: schema.users.username,
    nickname: schema.users.nickname,
    can_view: schema.projectGrants.canView,
    can_edit: schema.projectGrants.canEdit,
    can_manage: schema.projectGrants.canManage,
    granted_by: schema.projectGrants.grantedBy,
    created_at: schema.projectGrants.createdAt,
    updated_at: schema.projectGrants.updatedAt,
    revoked_at: schema.projectGrants.revokedAt,
  }).from(schema.projectGrants)
    .innerJoin(schema.users, eq(schema.users.id, schema.projectGrants.granteeUserId))
    .where(and(eq(schema.projectGrants.dramaId, dramaId), eq(schema.projectGrants.workspaceId, actor.workspace!.id)))
    .orderBy(schema.projectGrants.createdAt)
}

export async function setProjectGrant(actor: ProjectActor, dramaId: number, userId: number, input: { can_view?: unknown; can_edit?: unknown; can_manage?: unknown }) {
  const drama = await getProjectForActor(actor, dramaId, 'manage')
  await targetMember(actor, userId)
  const capabilities = normalizeCapabilities(input)
  const ts = now()
  await db.insert(schema.projectGrants).values({
    workspaceId: drama.workspaceId!,
    dramaId,
    granteeUserId: userId,
    canView: capabilities.can_view,
    canEdit: capabilities.can_edit,
    canManage: capabilities.can_manage,
    grantedBy: actor.user.id,
    createdAt: ts,
    updatedAt: ts,
  }).onDuplicateKeyUpdate({ set: {
    workspaceId: drama.workspaceId!,
    canView: capabilities.can_view,
    canEdit: capabilities.can_edit,
    canManage: capabilities.can_manage,
    grantedBy: actor.user.id,
    revokedAt: null,
    updatedAt: ts,
  } })
  await bumpProjectAccessVersion(dramaId)
  return { drama_id: dramaId, user_id: userId, ...capabilities }
}

export async function revokeProjectGrant(actor: ProjectActor, dramaId: number, userId: number) {
  const drama = await getProjectForActor(actor, dramaId, 'manage')
  const result = await db.update(schema.projectGrants).set({ revokedAt: now(), updatedAt: now() }).where(and(
    eq(schema.projectGrants.dramaId, dramaId),
    eq(schema.projectGrants.workspaceId, drama.workspaceId!),
    eq(schema.projectGrants.granteeUserId, userId),
    isNull(schema.projectGrants.revokedAt),
  ))
  if (!result[0]?.affectedRows) throw new WorkspaceError(404, '项目授权不存在')
  await bumpProjectAccessVersion(dramaId)
  return { drama_id: dramaId, user_id: userId, revoked: true }
}
