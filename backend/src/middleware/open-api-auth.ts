/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { randomUUID } from 'crypto'
import type { Context, Next } from 'hono'
import { eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { getApiKeyByFullKey } from '../services/open-api-keys.js'
import { parseOpenApiScopes, type OpenApiPrincipal } from '../services/open-api-types.js'
import { OpenApiError, openApiErrorResponse } from '../services/open-api-errors.js'
import { assertRateLimit } from '../services/open-api-rate-limit.js'
import { assertOpenApiSecrets } from '../services/open-api-config.js'
import { getOrCreatePersonalWorkspace, getWorkspaceContext } from '../services/workspace-context.js'
import { workspacesEnabled } from '../utils/workspace-scope.js'

declare module 'hono' {
  interface ContextVariableMap {
    openPrincipal: OpenApiPrincipal
  }
}

export async function openApiAuth(c: Context, next: Next) {
  const requestId = randomUUID()
  try {
    assertOpenApiSecrets()
    const match = /^Bearer (dm_[A-Za-z0-9_-]+)$/.exec(c.req.header('authorization') || '')
    if (!match) throw new OpenApiError('INVALID_API_KEY', 'API Key 无效', 401)
    const key = await getApiKeyByFullKey(match[1])
    if (!key) throw new OpenApiError('INVALID_API_KEY', 'API Key 无效', 401)
    if (key.revokedAt) throw new OpenApiError('KEY_REVOKED', 'API Key 已撤销', 403)
    if (key.expiresAt && Date.parse(key.expiresAt) <= Date.now()) {
      throw new OpenApiError('KEY_EXPIRED', 'API Key 已过期', 403)
    }
    const [user] = await db.select({ id: schema.users.id, username: schema.users.username, nickname: schema.users.nickname, status: schema.users.status })
      .from(schema.users).where(eq(schema.users.id, key.userId))
    if (!user || user.status !== 'active') throw new OpenApiError('INVALID_API_KEY', 'API Key 无效', 401)
    let workspaceId: number | null = null
    let workspaceType: 'personal' | 'team' | null = null
    if (workspacesEnabled()) {
      const workspace = key.workspaceId == null
        ? await getOrCreatePersonalWorkspace(user)
        : await getWorkspaceContext(user.id, key.workspaceId)
      if (!workspace) throw new OpenApiError('FORBIDDEN', '工作室权限已失效', 403)
      workspaceId = workspace.id
      workspaceType = workspace.type
    }
    const principal: OpenApiPrincipal = {
      userId: key.userId,
      username: user.username,
      workspaceId,
      workspaceType,
      apiKeyId: key.id,
      scopes: parseOpenApiScopes(key.scopesJson),
      requestId,
      source: 'open',
    }
    c.set('openPrincipal', principal)
    await assertRateLimit(key.id, key.rateLimitPerMinute)
    if (!key.lastUsedAt || Date.now() - Date.parse(key.lastUsedAt) > 60_000) {
      await db.update(schema.apiKeys).set({ lastUsedAt: now() }).where(eq(schema.apiKeys.id, key.id))
    }
    await next()
  } catch (err) {
    return openApiErrorResponse(c, err, requestId)
  }
}

export function requireOpenApiScope(principal: OpenApiPrincipal, scope: Parameters<typeof import('../services/open-api-types.js').hasOpenApiScope>[1]) {
  if (!principal.scopes.includes(scope) && principal.source !== 'playground') {
    throw new OpenApiError('INSUFFICIENT_SCOPE', 'API Key 缺少所需 scope', 403)
  }
}
