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

/** U8 工作室作用域与角色矩阵纯函数。 */
import type { Context } from 'hono'
import type { AuthUser } from '../services/auth.js'

export type WorkspaceRole = 'owner' | 'admin' | 'member'
export type ProjectCapability = 'view' | 'edit' | 'manage'
export type WorkspaceKind = 'personal' | 'team'

export interface WorkspaceContext {
  id: number
  type: WorkspaceKind
  name: string
  role: WorkspaceRole
  membershipVersion: number
}

export interface ProjectActor {
  user: AuthUser
  workspace?: WorkspaceContext
}

export function workspacesEnabled(): boolean {
  return /^(1|true|yes|on)$/i.test(process.env.WORKSPACES_ENABLED || '')
}

export function isWorkspaceManager(role: WorkspaceRole): boolean {
  return role === 'owner' || role === 'admin'
}

export function normalizeCapabilities(input: { can_view?: unknown; can_edit?: unknown; can_manage?: unknown }) {
  const canEdit = input.can_edit === true
  const canManage = input.can_manage === true
  return {
    can_view: true,
    can_edit: canEdit,
    can_manage: canManage,
  }
}

export function roleCanManageProjects(role: WorkspaceRole): boolean {
  return isWorkspaceManager(role)
}

export function projectActor(c: Context): ProjectActor {
  return { user: c.get('user'), workspace: c.get('workspace') }
}
