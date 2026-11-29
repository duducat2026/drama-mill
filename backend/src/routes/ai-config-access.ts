/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** AI 配置路由共享访问控制：先验证工作室成员，再按作用域查行。 */
import type { Context } from 'hono'
import { and, eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { aiConfigScopeCondition, resolveAiConfigScope } from '../services/ai-config-scope.js'
import { withParsedFields } from './ai-config-probe.js'

export async function loadAiConfigAccess(c: Context, id: number) {
  const user = c.get('user')
  const scope = await resolveAiConfigScope({ userId: user.id, workspaceId: c.get('workspace')?.id })
  if (!scope) return null
  const [row] = await db.select().from(schema.aiServiceConfigs).where(and(
    eq(schema.aiServiceConfigs.id, id),
    aiConfigScopeCondition(scope),
  )).limit(1)
  return row ? { row, scope } : null
}

export function serializeAiConfig(row: typeof schema.aiServiceConfigs.$inferSelect, canManage: boolean) {
  return { ...withParsedFields(row, !canManage), can_manage: canManage }
}

export function configForbidden(c: Context) {
  return c.json({ code: 403, message: '仅工作室 owner 或 admin 可管理共享 AI 配置' }, 403)
}
