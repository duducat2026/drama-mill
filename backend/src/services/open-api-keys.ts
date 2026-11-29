/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { and, desc, eq, isNull, or } from 'drizzle-orm'
import { randomBytes } from 'crypto'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { OpenApiError } from './open-api-errors.js'
import {
  OPEN_API_SCOPES, parseOpenApiScopes, type OpenApiScope,
} from './open-api-types.js'
import {
  decryptCallbackSecret, encryptCallbackSecret, hashOpenApiKey, newOpenApiKey,
} from '../utils/open-api-signature.js'
import { workspacesEnabled } from '../utils/workspace-scope.js'

export interface CreateApiKeyInput {
  name?: unknown
  scopes?: unknown
  expires_at?: unknown
  rate_limit_per_minute?: unknown
  max_active_jobs?: unknown
}

function bounded(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined || value === null || value === '') return fallback
  const number = Number(value)
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new OpenApiError('INVALID_REQUEST', `参数必须在 ${min}-${max} 之间`)
  }
  return number
}

export async function createApiKey(userId: number, input: CreateApiKeyInput, workspaceId?: number | null) {
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 128) throw new OpenApiError('INVALID_REQUEST', 'Key 名称必填且不超过 128 字符')
  if (!Array.isArray(input.scopes) || !input.scopes.length || input.scopes.some(scope => !OPEN_API_SCOPES.includes(scope as OpenApiScope))) {
    throw new OpenApiError('INVALID_REQUEST', 'scope 必须为允许的非空集合')
  }
  let expiresAt: string | null = null
  if (input.expires_at != null && input.expires_at !== '') {
    const date = new Date(String(input.expires_at))
    if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) {
      throw new OpenApiError('INVALID_REQUEST', '过期时间必须晚于当前时间')
    }
    expiresAt = date.toISOString()
  }
  const rateLimit = bounded(input.rate_limit_per_minute, 60, 1, 300)
  const maxActiveJobs = bounded(input.max_active_jobs, 5, 1, 20)
  const { fullKey, prefix } = newOpenApiKey()
  const callbackSecret = randomBytes(32).toString('base64url')
  const result = await db.insert(schema.apiKeys).values({
    userId,
    workspaceId: workspacesEnabled() ? workspaceId ?? null : null,
    name,
    keyPrefix: prefix,
    keyHash: hashOpenApiKey(fullKey),
    callbackSecretCiphertext: encryptCallbackSecret(callbackSecret),
    scopesJson: JSON.stringify([...new Set(input.scopes)]),
    rateLimitPerMinute: rateLimit,
    maxActiveJobs,
    expiresAt,
    createdAt: now(),
  })
  const id = Number((result[0] as { insertId?: number }).insertId)
  return { id, fullKey, callbackSecret }
}

function apiKeyScopeCondition(userId: number, workspaceId?: number | null, workspaceType?: 'personal' | 'team' | null) {
  const conditions = [eq(schema.apiKeys.userId, userId)]
  if (workspaceId != null) {
    conditions.push(workspaceType === 'personal'
      ? or(eq(schema.apiKeys.workspaceId, workspaceId), isNull(schema.apiKeys.workspaceId))!
      : eq(schema.apiKeys.workspaceId, workspaceId))
  }
  return and(...conditions)
}

export async function listApiKeys(userId: number, workspaceId?: number | null, workspaceType?: 'personal' | 'team' | null) {
  const rows = await db.select().from(schema.apiKeys)
    .where(apiKeyScopeCondition(userId, workspaceId, workspaceType)).orderBy(desc(schema.apiKeys.createdAt))
  return rows.map(toApiKeyDto)
}

export function toApiKeyDto(row: typeof schema.apiKeys.$inferSelect) {
  const expired = !!row.expiresAt && Date.parse(row.expiresAt) <= Date.now()
  return {
    id: row.id,
    workspace_id: row.workspaceId,
    name: row.name,
    key_prefix: row.keyPrefix,
    scopes: parseOpenApiScopes(row.scopesJson),
    rate_limit_per_minute: row.rateLimitPerMinute,
    max_active_jobs: row.maxActiveJobs,
    expires_at: row.expiresAt,
    revoked_at: row.revokedAt,
    last_used_at: row.lastUsedAt,
    created_at: row.createdAt,
    status: row.revokedAt ? 'revoked' : expired ? 'expired' : 'active',
  }
}

export async function revokeApiKey(userId: number, id: number, workspaceId?: number | null, workspaceType?: 'personal' | 'team' | null): Promise<boolean> {
  const result = await db.update(schema.apiKeys)
    .set({ revokedAt: now() })
    .where(and(eq(schema.apiKeys.id, id), apiKeyScopeCondition(userId, workspaceId, workspaceType)))
  return Number((result[0] as { affectedRows?: number }).affectedRows || 0) > 0
}

export async function getApiKeyByFullKey(fullKey: string) {
  const [row] = await db.select().from(schema.apiKeys).where(eq(schema.apiKeys.keyHash, hashOpenApiKey(fullKey)))
  return row || null
}

export function callbackSecretFor(row: typeof schema.apiKeys.$inferSelect): string {
  return decryptCallbackSecret(row.callbackSecretCiphertext)
}
