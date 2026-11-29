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

/**
 * AI 配置解析层：个人工作室只选本人配置，团队工作室只选同工作室共享配置。
 * 用户级模型调用总开关只拦新调用；在途任务恢复按落库 configId/workspaceId 精确续跑。
 */
import { and, desc, eq, inArray } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { assertAiCallEnabled } from './ai-switch.js'
import { logTaskProgress, logTaskWarn } from '../utils/task-logger.js'
import {
  isOfficialProvider, officialProviders, parseConfigQpm, parseConfigTemperature,
  type AIConfig, type ServiceType,
} from './ai-config-shared.js'
import {
  aiConfigRowMatchesScope, aiConfigScopeCondition, resolveAiConfigResumeScope,
  resolveAiConfigScope, type AiConfigScope, type AiConfigScopeInput,
} from './ai-config-scope.js'

export {
  getTextProviderBaseUrl, isOfficialProvider, officialProviders,
  parseConfigQpm, parseConfigTemperature, type AIConfig, type ServiceType,
} from './ai-config-shared.js'

const activeConfigLogStamp = new Map<string, string>()
const configByIdLogStamp = new Map<number, string>()

function parseModels(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const value = JSON.parse(raw)
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && !!item.trim()) : []
  } catch {
    return []
  }
}

/** ai_service_configs 行 → AIConfig（models 首位为默认模型）。 */
function toAIConfig(row: typeof schema.aiServiceConfigs.$inferSelect): AIConfig {
  const models = parseModels(row.model)
  return {
    provider: row.provider || '',
    baseUrl: row.baseUrl,
    apiKey: row.apiKey,
    model: models[0] || '',
    models,
    configId: row.id,
    workspaceId: row.workspaceId,
    temperature: parseConfigTemperature(row.settings),
    qpm: parseConfigQpm(row.settings),
  }
}

/** 作用域、服务类型、官方厂商与启用状态全部下推 SQL，按优先级取首条。 */
async function selectActiveConfig(serviceType: ServiceType, scope: AiConfigScope, allowAllUsers = false) {
  const conds = [
    eq(schema.aiServiceConfigs.serviceType, serviceType),
    eq(schema.aiServiceConfigs.isActive, true),
  ]
  const unscopedLegacy = scope.userId == null && scope.workspaceId == null
  if (!(allowAllUsers && unscopedLegacy)) conds.push(aiConfigScopeCondition(scope))
  const providers = officialProviders[serviceType]
  if (providers.length) conds.push(inArray(schema.aiServiceConfigs.provider, [...providers]))
  const [row] = await db.select().from(schema.aiServiceConfigs)
    .where(and(...conds))
    .orderBy(desc(schema.aiServiceConfigs.priority), desc(schema.aiServiceConfigs.id))
    .limit(1)
  return row ?? null
}

async function loadActiveConfig(serviceType: ServiceType, scope: AiConfigScope, allowAllUsers = false): Promise<AIConfig | null> {
  const active = await selectActiveConfig(serviceType, scope, allowAllUsers)
  if (!active) {
    logTaskWarn('AIConfig', 'active-config-missing', { serviceType, userId: scope.userId, workspaceId: scope.workspaceId })
    return null
  }
  const config = toAIConfig(active)
  const stamp = `${scope.workspaceId ?? 'legacy'}:${active.id}:${config.model}`
  if (activeConfigLogStamp.get(serviceType) !== stamp) {
    activeConfigLogStamp.set(serviceType, stamp)
    logTaskProgress('AIConfig', 'active-config-selected', {
      serviceType, configId: active.id, workspaceId: active.workspaceId,
      provider: active.provider, model: config.model, priority: active.priority,
    })
  }
  return config
}

/** 新调用入口：验证当前用户与工作室成员关系后解析配置，团队项目绝不回退个人配置。 */
export async function getActiveConfigForScope(serviceType: ServiceType, input: AiConfigScopeInput): Promise<AIConfig | null> {
  if (input.userId == null) {
    logTaskWarn('AIConfig', 'active-config-no-user', { serviceType })
    return null
  }
  await assertAiCallEnabled(input.userId)
  const scope = await resolveAiConfigScope(input)
  return scope ? loadActiveConfig(serviceType, scope) : null
}

export async function getActiveConfig(serviceType: ServiceType, userId?: number | null, workspaceId?: number | null): Promise<AIConfig | null> {
  return getActiveConfigForScope(serviceType, { userId, workspaceId })
}

/** 在途任务恢复：不过总开关、不校验实时成员关系，但严格保持任务落库时的工作室边界。 */
export async function getResumeConfig(serviceType: ServiceType, userId?: number | null, workspaceId?: number | null): Promise<AIConfig | null> {
  const scope = await resolveAiConfigResumeScope({ userId, workspaceId })
  return loadActiveConfig(serviceType, scope, true)
}

export async function getTextConfig(userId?: number | null, workspaceId?: number | null): Promise<AIConfig> {
  const config = await getActiveConfig('text', userId, workspaceId)
  if (!config) throw new Error('未配置文本模型，请先到「设置」页添加并启用 AI 服务')
  return config
}

/** 取当前作用域启用且优先级最高的官方配置 ID（创建集时自动锁定用）。 */
export async function getActiveConfigId(serviceType: ServiceType, userId?: number | null, workspaceId?: number | null): Promise<number | null> {
  if (userId == null) return null
  const scope = await resolveAiConfigScope({ userId, workspaceId })
  if (!scope) return null
  const row = await selectActiveConfig(serviceType, scope)
  return row ? row.id : null
}

/** 文本计价元数据：锁定配置失效时只在同一工作室作用域内回退。 */
export async function resolveTextConfigMeta(
  userId?: number | null,
  configId?: number | null,
  workspaceId?: number | null,
): Promise<{ configId: number | null; provider: string; model: string } | null> {
  if (userId == null) return null
  const scope = await resolveAiConfigScope({ userId, workspaceId })
  if (!scope) return null
  let row = null
  if (configId) {
    const [hit] = await db.select().from(schema.aiServiceConfigs).where(eq(schema.aiServiceConfigs.id, configId))
    if (hit && aiConfigRowMatchesScope(hit, scope)) row = hit
    else if (hit) logTaskWarn('AIConfig', 'config-ownership-denied', { configId, callerUserId: userId, workspaceId, ownerUserId: hit.userId })
  }
  if (!row) row = await selectActiveConfig('text', scope)
  if (!row) return null
  return { configId: row.id, provider: row.provider || '', model: parseModels(row.model)[0] || '' }
}

/** 锁定配置是否可用于调用者当前工作室；member 可使用团队共享配置。 */
export async function isConfigOwnedBy(configId: number, userId?: number | null, workspaceId?: number | null): Promise<boolean> {
  if (userId == null && workspaceId == null) return true
  if (userId == null) return false
  const scope = await resolveAiConfigScope({ userId, workspaceId })
  if (!scope) return false
  const [row] = await db.select({ userId: schema.aiServiceConfigs.userId, workspaceId: schema.aiServiceConfigs.workspaceId })
    .from(schema.aiServiceConfigs).where(eq(schema.aiServiceConfigs.id, configId))
  return !!row && aiConfigRowMatchesScope(row, scope)
}

export async function getConfigById(id: number, callerUserId?: number | null, workspaceId?: number | null): Promise<AIConfig | null> {
  const [row] = await db.select().from(schema.aiServiceConfigs).where(eq(schema.aiServiceConfigs.id, id))
  if (!row || !row.isActive) {
    logTaskWarn('AIConfig', 'config-by-id-missing', { configId: id })
    return null
  }
  if (callerUserId != null || workspaceId != null) {
    const scope = callerUserId == null ? null : await resolveAiConfigScope({ userId: callerUserId, workspaceId })
    if (!scope || !aiConfigRowMatchesScope(row, scope)) {
      logTaskWarn('AIConfig', 'config-ownership-denied', { configId: id, callerUserId, workspaceId, ownerUserId: row.userId })
      return null
    }
  }
  await assertAiCallEnabled(callerUserId ?? row.userId)
  if (!isOfficialProvider(row.serviceType as ServiceType, row.provider)) {
    logTaskWarn('AIConfig', 'config-by-id-unsupported-provider', {
      configId: id, serviceType: row.serviceType, provider: row.provider,
    })
    return null
  }
  const config = toAIConfig(row)
  const stamp = `${row.workspaceId ?? 'legacy'}:${row.provider}:${config.model}:${row.serviceType}`
  if (configByIdLogStamp.get(id) !== stamp) {
    configByIdLogStamp.set(id, stamp)
    logTaskProgress('AIConfig', 'config-by-id-selected', {
      configId: id, workspaceId: row.workspaceId, provider: row.provider,
      model: config.model, serviceType: row.serviceType,
    })
  }
  return config
}

/** 在途任务按落库 configId 精确恢复，不过总开关，也不受成员移除影响。 */
export async function getResumeConfigById(id: number): Promise<AIConfig | null> {
  const [row] = await db.select().from(schema.aiServiceConfigs).where(eq(schema.aiServiceConfigs.id, id))
  if (!row || !row.isActive) {
    logTaskWarn('AIConfig', 'resume-config-by-id-missing', { configId: id })
    return null
  }
  if (!isOfficialProvider(row.serviceType as ServiceType, row.provider)) {
    logTaskWarn('AIConfig', 'resume-config-by-id-unsupported-provider', {
      configId: id, serviceType: row.serviceType, provider: row.provider,
    })
    return null
  }
  return toAIConfig(row)
}
