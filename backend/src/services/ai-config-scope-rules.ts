/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** AI 配置作用域纯规则：单元测试与调用方无需初始化数据库。 */
import { isWorkspaceManager, workspacesEnabled, type WorkspaceKind, type WorkspaceRole } from '../utils/workspace-scope.js'

export interface AiConfigScopeInput {
  userId?: number | null
  workspaceId?: number | null
}

export interface AiConfigScope extends AiConfigScopeInput {
  workspaceType: WorkspaceKind | null
  role: WorkspaceRole | null
}

/** 个人配置兼容历史 NULL；团队配置必须严格属于当前工作室。 */
export function aiConfigRowMatchesScope(
  row: { userId: number | null; workspaceId: number | null },
  scope: AiConfigScope,
): boolean {
  if (!workspacesEnabled()) return scope.userId == null || row.userId === scope.userId
  if (scope.workspaceType === 'team') return scope.workspaceId != null && row.workspaceId === scope.workspaceId
  if (scope.workspaceType === 'personal') {
    return row.userId === scope.userId && (row.workspaceId == null || row.workspaceId === scope.workspaceId)
  }
  return false
}

export function canManageAiConfig(scope: AiConfigScope): boolean {
  if (!workspacesEnabled()) return scope.userId != null
  return scope.role != null && isWorkspaceManager(scope.role)
}
