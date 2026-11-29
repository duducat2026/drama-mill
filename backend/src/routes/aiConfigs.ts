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
 * AI 服务配置 CRUD：按当前工作室隔离，owner/admin 可写，member 只读元数据。
 * API Key 只写不读；PUT 留空保持原值。base_url 入库前统一过 SSRF 出网校验。
 */
import { Hono } from 'hono'
import { and, desc, eq } from 'drizzle-orm'
import { db, getInsertId, schema } from '../db/index.js'
import { success, notFound, created, badRequest, now } from '../utils/response.js'
import { toSnakeCase } from '../utils/transform.js'
import { isOfficialProvider } from '../services/ai.js'
import {
  aiConfigScopeCondition, canManageAiConfig, resolveAiConfigScope,
} from '../services/ai-config-scope.js'
import { workspacesEnabled } from '../utils/workspace-scope.js'
import { normalizeTemperature, withParsedFields, unsafeBaseUrl } from './ai-config-probe.js'
import { configForbidden, loadAiConfigAccess, serializeAiConfig } from './ai-config-access.js'
import aiConfigTests from './ai-config-tests.js'

const app = new Hono()
app.route('/', aiConfigTests)

async function currentScope(c: any) {
  const user = c.get('user')
  return resolveAiConfigScope({ userId: user.id, workspaceId: c.get('workspace')?.id })
}

// GET /ai-configs — 当前工作室配置列表，可按 service_type 过滤
app.get('/', async (c) => {
  const scope = await currentScope(c)
  if (!scope) return c.json({ code: 403, message: '工作室权限已失效' }, 403)
  const serviceType = c.req.query('service_type')
  const conds = [aiConfigScopeCondition(scope)]
  if (serviceType) conds.push(eq(schema.aiServiceConfigs.serviceType, serviceType))
  const rows = await db.select().from(schema.aiServiceConfigs)
    .where(and(...conds))
    .orderBy(desc(schema.aiServiceConfigs.updatedAt), desc(schema.aiServiceConfigs.id))
  return success(c, rows.map((row) => serializeAiConfig(row, canManageAiConfig(scope))))
})

// POST /ai-configs — 新建配置（provider 必须在官方白名单内）
app.post('/', async (c) => {
  const scope = await currentScope(c)
  if (!scope) return c.json({ code: 403, message: '工作室权限已失效' }, 403)
  if (!canManageAiConfig(scope)) return configForbidden(c)
  const user = c.get('user')
  const body = await c.req.json()
  const ts = now()
  if (!body.service_type || !body.provider) return badRequest(c, 'service_type and provider are required')
  if (!isOfficialProvider(body.service_type, body.provider)) return badRequest(c, 'Unsupported service_type/provider')
  const baseUrl = body.base_url || ''
  const baseUrlError = await unsafeBaseUrl(baseUrl)
  if (baseUrlError) return badRequest(c, baseUrlError)

  let temperature: number | null = null
  if ('temperature' in body) {
    try {
      temperature = normalizeTemperature(body.temperature)
    } catch {
      return badRequest(c, 'temperature must be a number between 0 and 2')
    }
  }
  const res = await db.insert(schema.aiServiceConfigs).values({
    settings: temperature !== null ? JSON.stringify({ temperature }) : null,
    userId: user.id,
    workspaceId: workspacesEnabled() ? scope.workspaceId : null,
    createdAt: ts,
    updatedAt: ts,
    isActive: true,
    priority: body.priority || 0,
    model: JSON.stringify(body.model || []),
    apiKey: body.api_key || '',
    baseUrl,
    name: body.name || `${body.provider}-${body.service_type}`,
    provider: body.provider,
    serviceType: body.service_type,
  })
  const [row] = await db.select().from(schema.aiServiceConfigs)
    .where(eq(schema.aiServiceConfigs.id, getInsertId(res)))
  return created(c, { ...withParsedFields(row), can_manage: true })
})

// GET /ai-configs/:id
app.get('/:id', async (c) => {
  const access = await loadAiConfigAccess(c, Number(c.req.param('id')))
  if (!access) return notFound(c)
  return success(c, serializeAiConfig(access.row, canManageAiConfig(access.scope)))
})

// PUT /ai-configs/:id — 增量更新；service_type/provider 合并现值后仍需过白名单
const PUT_FIELD_MAP: Record<string, string> = {
  name: 'name',
  base_url: 'baseUrl',
  priority: 'priority',
  is_active: 'isActive',
}

app.put('/:id', async (c) => {
  const id = Number(c.req.param('id'))
  const access = await loadAiConfigAccess(c, id)
  if (!access) return notFound(c)
  if (!canManageAiConfig(access.scope)) return configForbidden(c)
  const { row: existing, scope } = access
  const body = await c.req.json()
  const serviceType = 'service_type' in body ? body.service_type : existing.serviceType
  const provider = 'provider' in body ? body.provider : existing.provider
  if (!isOfficialProvider(serviceType, provider)) return badRequest(c, 'Unsupported service_type/provider')
  if ('base_url' in body) {
    const baseUrlError = await unsafeBaseUrl(body.base_url)
    if (baseUrlError) return badRequest(c, baseUrlError)
  }

  const updates: Record<string, any> = { updatedAt: now() }
  if ('service_type' in body) updates.serviceType = body.service_type
  if ('provider' in body) updates.provider = body.provider
  for (const [snake, camel] of Object.entries(PUT_FIELD_MAP)) {
    if (snake in body) updates[camel] = body[snake]
  }
  const nextApiKey = typeof body.api_key === 'string' ? body.api_key.trim() : ''
  if (nextApiKey) updates.apiKey = nextApiKey
  if ('model' in body) updates.model = JSON.stringify(body.model)
  if ('temperature' in body) {
    let temperature: number | null
    try {
      temperature = normalizeTemperature(body.temperature)
    } catch {
      return badRequest(c, 'temperature must be a number between 0 and 2')
    }
    let settings: Record<string, any> = {}
    try { settings = existing.settings ? JSON.parse(existing.settings) : {} } catch { settings = {} }
    if (temperature === null) delete settings.temperature
    else settings.temperature = temperature
    updates.settings = Object.keys(settings).length ? JSON.stringify(settings) : null
  }
  await db.update(schema.aiServiceConfigs).set(updates).where(and(
    eq(schema.aiServiceConfigs.id, id), aiConfigScopeCondition(scope),
  ))
  return success(c)
})

// DELETE /ai-configs/:id — 物理删行
app.delete('/:id', async (c) => {
  const access = await loadAiConfigAccess(c, Number(c.req.param('id')))
  if (!access) return notFound(c)
  if (!canManageAiConfig(access.scope)) return configForbidden(c)
  await db.delete(schema.aiServiceConfigs).where(and(
    eq(schema.aiServiceConfigs.id, access.row.id), aiConfigScopeCondition(access.scope),
  ))
  return success(c)
})

// GET /ai-providers — 供应商目录（预置模型 JSON 展开后给前端）
export const aiProviders = new Hono()
aiProviders.get('/', async (c) => {
  const rows = await db.select().from(schema.aiServiceProviders)
  const parsed = rows.map((r) => ({
    ...toSnakeCase(r),
    preset_models: r.presetModels ? JSON.parse(r.presetModels) : [],
  }))
  return success(c, parsed)
})

export default app
