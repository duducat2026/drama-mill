/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** 工作室、成员、邀请、项目授权与用量 API（经 ~/composables/useApi 汇总导出）。 */
import { api } from './core'

export type WorkspaceRole = 'owner' | 'admin' | 'member'

export interface Workspace {
  id: number
  type: 'personal' | 'team'
  name: string
  role: WorkspaceRole
  membershipVersion: number
}

export interface WorkspaceSession {
  token: string
  workspace: Workspace
  workspaces?: Workspace[]
}

export interface WorkspaceMember {
  user_id: number
  username: string
  nickname: string | null
  role: WorkspaceRole
  status: string
  version: number
  invited_by: number | null
  created_at: string
  updated_at: string
}

export interface WorkspaceInvite {
  id: number
  workspace_id: number
  email: string | null
  username: string | null
  role: WorkspaceRole
  expires_at: string
  token?: string
  accepted_at?: string | null
  revoked_at?: string | null
  inviter_username?: string
}

export interface ProjectGrant {
  id: number
  user_id: number
  username: string
  nickname: string | null
  can_view: boolean
  can_edit: boolean
  can_manage: boolean
  revoked_at: string | null
}

export interface WorkspaceUsage {
  storage: {
    used_bytes: number
    reserved_bytes: number
    quota_bytes: number
    default_quota_bytes: number
    custom_quota: boolean
    exceeded: boolean
    blocked: boolean
    percent: number
  }
  monthly_cost: {
    month: string
    used_cny: number
    reserved_cny: number
    budget_cny: number | null
    exceeded: boolean
    blocked: boolean
    percent: number
  }
}

export const workspaceAPI = {
  list: () => api.get<{ items: Workspace[]; current_workspace_id: number; enabled: boolean }>('/workspaces'),
  current: () => api.get<Workspace & { role: WorkspaceRole; membership_version: number }>('/workspaces/current'),
  create: (name: string) => api.post<WorkspaceSession & { workspaces: Workspace[] }>('/workspaces', { name }),
  switch: (workspaceId: number) => api.post<WorkspaceSession>('/workspaces/switch', { workspace_id: workspaceId }),
  update: (data: { name?: string; storage_quota_bytes?: number | null; monthly_cost_budget_cny?: number | null }) => api.put('/workspaces/current', data),
  transferOwner: (targetUserId: number, password: string, workspaceName: string) => api.post<{ transferred: boolean; token: string }>('/workspaces/transfer-owner', {
    target_user_id: targetUserId, password, workspace_name: workspaceName,
  }),
  disband: (password: string, workspaceName: string) => api.del<{ disbanded: boolean; token: string; workspace: Workspace }>('/workspaces/current', {
    password, workspace_name: workspaceName,
  }),
}

export const workspaceMemberAPI = {
  list: () => api.get<{ items: WorkspaceMember[] }>('/workspaces/members'),
  updateRole: (userId: number, role: WorkspaceRole) => api.put(`/workspaces/members/${userId}`, { role }),
  remove: (userId: number) => api.del(`/workspaces/members/${userId}`),
}

export const workspaceInviteAPI = {
  list: () => api.get<{ items: WorkspaceInvite[] }>('/workspaces/invites'),
  create: (data: { email?: string; username?: string; role: WorkspaceRole }) => api.post<WorkspaceInvite>('/workspaces/invites', data),
  revoke: (id: number) => api.del(`/workspaces/invites/${id}`),
  preview: (token: string) => api.get<{ workspace_id: number; workspace_name: string; role: WorkspaceRole; username: string | null; expires_at: string }>(`/workspaces/invites/${encodeURIComponent(token)}/preview`),
  accept: (token: string) => api.post<WorkspaceSession & { already_member: boolean }>(`/workspaces/invites/${encodeURIComponent(token)}/accept`),
}

export const projectGrantAPI = {
  list: (dramaId: number) => api.get<{ items: ProjectGrant[] }>(`/dramas/${dramaId}/grants`),
  set: (dramaId: number, userId: number, capabilities: { can_view: boolean; can_edit: boolean; can_manage: boolean }) => api.put(`/dramas/${dramaId}/grants/${userId}`, capabilities),
  revoke: (dramaId: number, userId: number) => api.del(`/dramas/${dramaId}/grants/${userId}`),
}

export const workspaceUsageAPI = {
  get: () => api.get<WorkspaceUsage>('/workspaces/usage'),
}
