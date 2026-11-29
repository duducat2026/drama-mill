/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { randomUUID } from 'crypto'
import { and, asc, count, eq, inArray, isNull, or } from 'drizzle-orm'
import { db, getInsertId, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { OpenApiError, invalidRequest } from './open-api-errors.js'
import type { OpenApiPrincipal } from './open-api-types.js'
import type { prepareOpenRequest } from './open-api-precheck.js'
import type { OpenJobRow } from './open-api-dto.js'

type PreparedOpenRequest = Awaited<ReturnType<typeof prepareOpenRequest>>

function jobScopeCondition(principal: OpenApiPrincipal) {
  if (principal.workspaceId == null) return isNull(schema.openJobs.workspaceId)
  return principal.workspaceType === 'personal'
    ? or(eq(schema.openJobs.workspaceId, principal.workspaceId), isNull(schema.openJobs.workspaceId))!
    : eq(schema.openJobs.workspaceId, principal.workspaceId)
}

function jobValues(principal: OpenApiPrincipal, prepared: PreparedOpenRequest, requestHash: string) {
  const { request, config, model } = prepared
  if (!request.clientToken) invalidRequest('client_token 必填')
  const { clientToken, precheckToken: _precheckToken, ...dispatchRequest } = request
  const timestamp = now()
  return {
    jobId: randomUUID(),
    userId: principal.userId,
    workspaceId: prepared.attribution.workspaceId ?? null,
    apiKeyId: principal.apiKeyId,
    source: principal.source,
    kind: request.kind,
    status: 'queued',
    clientToken,
    requestHash,
    requestJson: JSON.stringify({ ...dispatchRequest, configId: config.configId ?? null }),
    userDataJson: request.userData === undefined ? null : JSON.stringify(request.userData),
    notifyAddress: request.notifyAddress || null,
    provider: config.provider,
    model,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
}

function idempotentResult(existing: OpenJobRow | undefined, requestHash: string): { job: OpenJobRow; created: false } | null {
  if (!existing) return null
  if (existing.requestHash !== requestHash) {
    throw new OpenApiError('IDEMPOTENCY_CONFLICT', 'client_token 已用于不同请求', 409)
  }
  return { job: existing, created: false }
}

async function createForPlayground(
  principal: OpenApiPrincipal,
  prepared: PreparedOpenRequest,
  requestHash: string,
): Promise<{ job: OpenJobRow; created: boolean }> {
  return db.transaction(async tx => {
    // api_key_id 为 NULL 时不触发 (api_key_id, client_token) 唯一索引；
    // 先锁用户行，让同用户的并发提交串行查重后再插入。
    const [user] = await tx.select({ id: schema.users.id }).from(schema.users)
      .where(eq(schema.users.id, principal.userId)).for('update')
    if (!user) throw new OpenApiError('UNAUTHORIZED', '用户不存在', 401)
    const [existing] = await tx.select().from(schema.openJobs).where(and(
      eq(schema.openJobs.userId, principal.userId),
      eq(schema.openJobs.source, principal.source),
      jobScopeCondition(principal),
      isNull(schema.openJobs.apiKeyId),
      eq(schema.openJobs.clientToken, prepared.request.clientToken!),
    )).orderBy(asc(schema.openJobs.id)).limit(1).for('update')
    const replay = idempotentResult(existing, requestHash)
    if (replay) return replay
    const result = await tx.insert(schema.openJobs).values(jobValues(principal, prepared, requestHash))
    const id = getInsertId(result)
    const [job] = await tx.select().from(schema.openJobs).where(eq(schema.openJobs.id, id))
    return { job, created: true }
  })
}

async function createForKey(
  principal: OpenApiPrincipal & { apiKeyId: number },
  prepared: PreparedOpenRequest,
  requestHash: string,
): Promise<{ job: OpenJobRow; created: boolean }> {
  return db.transaction(async tx => {
    const [key] = await tx.select().from(schema.apiKeys)
      .where(eq(schema.apiKeys.id, principal.apiKeyId)).for('update')
    if (!key || key.userId !== principal.userId || key.revokedAt || (key.expiresAt && Date.parse(key.expiresAt) <= Date.now())) {
      throw new OpenApiError('INVALID_API_KEY', 'API Key 已失效', 401)
    }
    if (principal.workspaceType === 'team' && key.workspaceId !== principal.workspaceId) {
      throw new OpenApiError('INVALID_API_KEY', 'API Key 工作室不匹配', 401)
    }
    const [existing] = await tx.select().from(schema.openJobs).where(and(
      eq(schema.openJobs.apiKeyId, principal.apiKeyId),
      eq(schema.openJobs.clientToken, prepared.request.clientToken!),
    ))
    const replay = idempotentResult(existing, requestHash)
    if (replay) return replay
    const [active] = await tx.select({ value: count() }).from(schema.openJobs).where(and(
      eq(schema.openJobs.apiKeyId, principal.apiKeyId),
      inArray(schema.openJobs.status, ['queued', 'dispatching', 'running']),
    ))
    if ((active?.value || 0) >= key.maxActiveJobs) {
      throw new OpenApiError('RATE_LIMITED', '在途作业已达上限', 429)
    }
    const result = await tx.insert(schema.openJobs).values(jobValues(principal, prepared, requestHash))
    const id = getInsertId(result)
    const [job] = await tx.select().from(schema.openJobs).where(eq(schema.openJobs.id, id))
    return { job, created: true }
  })
}

export async function createOpenJobRecord(
  principal: OpenApiPrincipal,
  prepared: PreparedOpenRequest,
  requestHash: string,
): Promise<{ job: OpenJobRow; created: boolean }> {
  if (principal.apiKeyId == null) return createForPlayground(principal, prepared, requestHash)
  return createForKey(principal as OpenApiPrincipal & { apiKeyId: number }, prepared, requestHash)
}
