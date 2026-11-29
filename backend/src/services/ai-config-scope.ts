/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** AI 配置的工作室作用域：个人配置只归本人，团队配置按工作室共享。 */
import { and, eq, isNull, or, sql, type SQL } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { workspacesEnabled, type WorkspaceRole } from '../utils/workspace-scope.js'
import type { AiConfigScope, AiConfigScopeInput } from './ai-config-scope-rules.js'

export { aiConfigRowMatchesScope, canManageAiConfig } from './ai-config-scope-rules.js'
export type { AiConfigScope, AiConfigScopeInput }

type ScopeRow = {
  id: number
  type: string
  role: string | null
  membershipStatus?: string | null
  workspaceStatus?: string | null
}

function toScope(row: ScopeRow, userId: number | null): AiConfigScope {
  return {
    userId,
    workspaceId: row.id,
    workspaceType: row.type === 'personal' ? 'personal' : row.type === 'team' ? 'team' : null,
    role: row.role as WorkspaceRole | null,
  }
}

/** 新调用必须验证有效成员关系；member 可使用共享配置，但写权限由 canManageAiConfig 控制。 */
export async function resolveAiConfigScope(input: AiConfigScopeInput): Promise<AiConfigScope | null> {
  const userId = input.userId ?? null
  if (!workspacesEnabled()) return { userId, workspaceId: null, workspaceType: null, role: null }
  if (userId == null) return null
  if (input.workspaceId != null) {
    const [row] = await db.select({
      id: schema.workspaces.id,
      type: schema.workspaces.type,
      role: schema.workspaceMemberships.role,
      membershipStatus: schema.workspaceMemberships.status,
      workspaceStatus: schema.workspaces.status,
    }).from(schema.workspaces)
      .innerJoin(schema.workspaceMemberships, eq(schema.workspaceMemberships.workspaceId, schema.workspaces.id))
      .where(and(
        eq(schema.workspaces.id, input.workspaceId),
        eq(schema.workspaceMemberships.userId, userId),
        eq(schema.workspaceMemberships.status, 'active'),
        eq(schema.workspaces.status, 'active'),
      )).limit(1)
    return row ? toScope(row, userId) : null
  }
  const [row] = await db.select({
    id: schema.workspaces.id,
    type: schema.workspaces.type,
    role: schema.workspaceMemberships.role,
  }).from(schema.workspaces)
    .innerJoin(schema.workspaceMemberships, eq(schema.workspaceMemberships.workspaceId, schema.workspaces.id))
    .where(and(
      eq(schema.workspaces.personalUserId, userId),
      eq(schema.workspaceMemberships.userId, userId),
      eq(schema.workspaceMemberships.status, 'active'),
      eq(schema.workspaces.status, 'active'),
    )).limit(1)
  return row ? toScope(row, userId) : null
}

/** 在途任务恢复只认落库工作室，不要求操作者仍是成员，也不受模型调用总开关影响。 */
export async function resolveAiConfigResumeScope(input: AiConfigScopeInput): Promise<AiConfigScope> {
  const userId = input.userId ?? null
  if (!workspacesEnabled()) return { userId, workspaceId: null, workspaceType: null, role: null }
  if (input.workspaceId != null) {
    const [row] = await db.select({ id: schema.workspaces.id, type: schema.workspaces.type })
      .from(schema.workspaces).where(eq(schema.workspaces.id, input.workspaceId)).limit(1)
    return row ? toScope({ ...row, role: null }, userId) : { userId, workspaceId: input.workspaceId, workspaceType: null, role: null }
  }
  if (userId != null) {
    const [row] = await db.select({ id: schema.workspaces.id, type: schema.workspaces.type })
      .from(schema.workspaces).where(eq(schema.workspaces.personalUserId, userId)).limit(1)
    if (row) return toScope({ ...row, role: null }, userId)
  }
  return { userId, workspaceId: null, workspaceType: null, role: null }
}

/** 下推 SQL 作用域；个人工作室兼容回填前的 NULL workspace_id，团队工作室严格隔离。 */
export function aiConfigScopeCondition(scope: AiConfigScope): SQL {
  if (!workspacesEnabled()) {
    return scope.userId == null ? sql`0 = 1` : eq(schema.aiServiceConfigs.userId, scope.userId)
  }
  if (scope.workspaceType === 'team') {
    return scope.workspaceId == null ? sql`0 = 1` : eq(schema.aiServiceConfigs.workspaceId, scope.workspaceId)
  }
  if (scope.workspaceType === 'personal' && scope.userId != null) {
    return and(
      eq(schema.aiServiceConfigs.userId, scope.userId),
      scope.workspaceId == null
        ? isNull(schema.aiServiceConfigs.workspaceId)
        : or(eq(schema.aiServiceConfigs.workspaceId, scope.workspaceId), isNull(schema.aiServiceConfigs.workspaceId)),
    )!
  }
  return sql`0 = 1`
}
