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

/** Drizzle schema — U8 工作室、成员、邀请、项目授权与媒体登记。 */
import {
  mysqlTable, int, bigint, varchar, boolean, double, index, uniqueIndex,
} from 'drizzle-orm/mysql-core'

export const workspaces = mysqlTable('workspaces', {
  id: int('id').primaryKey().autoincrement(),
  type: varchar('type', { length: 16 }).notNull().default('team'),
  name: varchar('name', { length: 128 }).notNull(),
  ownerUserId: int('owner_user_id').notNull(),
  personalUserId: int('personal_user_id'),
  status: varchar('status', { length: 16 }).notNull().default('active'),
  storageQuotaBytes: bigint('storage_quota_bytes', { mode: 'number' }),
  storageReservedBytes: bigint('storage_reserved_bytes', { mode: 'number' }).notNull().default(0),
  monthlyCostBudgetCny: double('monthly_cost_budget_cny'),
  monthlyCostReservedCny: double('monthly_cost_reserved_cny').notNull().default(0),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
  updatedAt: varchar('updated_at', { length: 64 }).notNull(),
  deletedAt: varchar('deleted_at', { length: 64 }),
}, (t) => [
  uniqueIndex('uk_workspaces_personal_user').on(t.personalUserId),
  index('idx_workspaces_owner_status').on(t.ownerUserId, t.status),
])

export const workspaceMemberships = mysqlTable('workspace_memberships', {
  id: int('id').primaryKey().autoincrement(),
  workspaceId: int('workspace_id').notNull(),
  userId: int('user_id').notNull(),
  role: varchar('role', { length: 16 }).notNull().default('member'),
  status: varchar('status', { length: 16 }).notNull().default('active'),
  version: int('version').notNull().default(1),
  invitedBy: int('invited_by'),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
  updatedAt: varchar('updated_at', { length: 64 }).notNull(),
}, (t) => [
  uniqueIndex('uk_workspace_membership').on(t.workspaceId, t.userId),
  index('idx_workspace_membership_user').on(t.userId, t.status),
])

export const workspaceInvites = mysqlTable('workspace_invites', {
  id: int('id').primaryKey().autoincrement(),
  workspaceId: int('workspace_id').notNull(),
  inviterUserId: int('inviter_user_id').notNull(),
  email: varchar('email', { length: 255 }),
  username: varchar('username', { length: 64 }),
  role: varchar('role', { length: 16 }).notNull().default('member'),
  tokenHash: varchar('token_hash', { length: 64 }).notNull(),
  expiresAt: varchar('expires_at', { length: 64 }).notNull(),
  acceptedAt: varchar('accepted_at', { length: 64 }),
  revokedAt: varchar('revoked_at', { length: 64 }),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
}, (t) => [
  uniqueIndex('uk_workspace_invite_token').on(t.tokenHash),
  index('idx_workspace_invite_workspace').on(t.workspaceId, t.revokedAt, t.expiresAt),
])

export const projectGrants = mysqlTable('project_grants', {
  id: int('id').primaryKey().autoincrement(),
  workspaceId: int('workspace_id').notNull(),
  dramaId: int('drama_id').notNull(),
  granteeUserId: int('grantee_user_id').notNull(),
  canView: boolean('can_view').notNull().default(true),
  canEdit: boolean('can_edit').notNull().default(false),
  canManage: boolean('can_manage').notNull().default(false),
  grantedBy: int('granted_by').notNull(),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
  updatedAt: varchar('updated_at', { length: 64 }).notNull(),
  revokedAt: varchar('revoked_at', { length: 64 }),
}, (t) => [
  uniqueIndex('uk_project_grant').on(t.dramaId, t.granteeUserId),
  index('idx_project_grant_workspace_user').on(t.workspaceId, t.granteeUserId, t.revokedAt),
])

export const mediaObjects = mysqlTable('media_objects', {
  id: int('id').primaryKey().autoincrement(),
  workspaceId: int('workspace_id').notNull(),
  userId: int('user_id'),
  dramaId: int('drama_id'),
  episodeId: int('episode_id'),
  path: varchar('path', { length: 512 }).notNull(),
  mimeType: varchar('mime_type', { length: 128 }).notNull(),
  sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
  sha256: varchar('sha256', { length: 64 }).notNull(),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
  deletedAt: varchar('deleted_at', { length: 64 }),
}, (t) => [
  uniqueIndex('uk_media_objects_path').on(t.path),
  index('idx_media_objects_workspace').on(t.workspaceId, t.deletedAt),
  index('idx_media_objects_project').on(t.dramaId, t.episodeId, t.deletedAt),
])
