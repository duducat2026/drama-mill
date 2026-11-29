/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { getActiveConfig } from './ai.js'
import { AiCallDisabledError, assertAiCallEnabled } from './ai-switch.js'
import { lookupPrice } from './cost-price-lookup.js'
import { estimateVideoBatch } from './cost-estimate.js'
import { getUserQuotaStatus } from './storage-quota.js'
import { OpenApiError } from './open-api-errors.js'
import type { NormalizedOpenRequest, OpenApiPrincipal, OpenJobKind } from './open-api-types.js'
import { normalizeOpenApiRequest, businessRequestHash } from './open-api-validation.js'
import { signPrecheckToken, verifyPrecheckToken } from '../utils/open-api-signature.js'
import { resolveWorkspaceAttribution, pricingUserId } from './workspace-attribution.js'
import { getWorkspaceQuotaStatus } from './workspace-quota.js'
import { getWorkspaceCostStatus } from './workspace-costs.js'
import { workspacesEnabled } from '../utils/workspace-scope.js'

export async function prepareOpenRequest(
  principal: OpenApiPrincipal,
  kind: OpenJobKind,
  raw: unknown,
  requireClientToken = true,
) {
  const request = normalizeOpenApiRequest(kind, raw, requireClientToken)
  try {
    await assertAiCallEnabled(principal.userId)
  } catch (err) {
    if (err instanceof AiCallDisabledError) throw new OpenApiError('AI_DISABLED', err.message, 409)
    throw err
  }
  const attribution = await resolveWorkspaceAttribution({ userId: principal.userId, workspaceId: principal.workspaceId })
  if (workspacesEnabled() && (!attribution.workspaceId || (principal.workspaceId != null && attribution.workspaceId !== principal.workspaceId))) {
    throw new OpenApiError('INVALID_REQUEST', '工作室不可用', 409)
  }
  const config = await getActiveConfig(kind, principal.userId, attribution.workspaceId)
  if (!config) throw new OpenApiError('INVALID_REQUEST', `未配置可用的${kind === 'image' ? '图片' : '视频'}模型`, 400)
  const model = request.model || config.model
  if (request.model && request.model !== config.model && !config.models?.includes(request.model)) {
    throw new OpenApiError('INVALID_REQUEST', 'model 不属于当前可用配置')
  }
  if (workspacesEnabled()) {
    if (!attribution.workspaceId) throw new OpenApiError('INVALID_REQUEST', '工作室不可用', 409)
    const [quota, cost] = await Promise.all([
      getWorkspaceQuotaStatus(attribution.workspaceId),
      getWorkspaceCostStatus(attribution.workspaceId),
    ])
    if (quota.blocked) throw new OpenApiError('QUOTA_EXCEEDED', '工作室存储配额不足', 409)
    if (cost.blocked) throw new OpenApiError('BUDGET_EXCEEDED', '工作室月度成本预算不足', 409)
  } else {
    const quota = await getUserQuotaStatus(principal.userId)
    if (quota.exceeded) throw new OpenApiError('QUOTA_EXCEEDED', '存储配额已超额', 409)
  }
  return { request: { ...request, model }, config, model, attribution }
}

export function precheckSubject(principal: OpenApiPrincipal): string {
  return `${principal.userId}:${principal.workspaceId ?? 'legacy'}:${principal.apiKeyId ?? 'playground'}`
}

export async function precheckOpenRequest(principal: OpenApiPrincipal, kind: OpenJobKind, raw: unknown) {
  const { request, config, model, attribution } = await prepareOpenRequest(principal, kind, raw, false)
  let amount: number | null = null
  let priceMissing = true
  if (kind === 'video') {
    const estimate = await estimateVideoBatch({
      provider: config.provider, model, count: 1, seconds: Number(request.params.duration) || 5, userId: pricingUserId(attribution, principal.userId),
    })
    amount = estimate.userPrice ?? estimate.listPrice
    priceMissing = estimate.missing
  } else {
    const [userPrice, listPrice] = await Promise.all([
      lookupPrice(config.provider, model, pricingUserId(attribution, principal.userId)),
      lookupPrice(config.provider, model, null),
    ])
    const price = userPrice?.billingType === 'image' ? userPrice : listPrice?.billingType === 'image' ? listPrice : null
    amount = price ? price.unitPrice : null
    priceMissing = !price
  }
  const requestHash = businessRequestHash(request)
  const expiresAt = new Date(Date.now() + 5 * 60_000)
  const precheckToken = signPrecheckToken({
    sub: precheckSubject(principal), request_hash: requestHash, exp: Math.floor(expiresAt.getTime() / 1000),
  })
  return {
    valid: true,
    request_hash: `sha256:${requestHash}`,
    precheck_token: precheckToken,
    expires_at: expiresAt.toISOString(),
    resolved: { provider: config.provider, model },
    estimate: { amount, currency: 'CNY', price_missing: priceMissing },
    warnings: priceMissing ? ['暂无可计价目，将按供应商实际用量记账'] : [],
  }
}

export function assertPrecheckToken(principal: OpenApiPrincipal, request: NormalizedOpenRequest) {
  if (!request.precheckToken) return
  const valid = verifyPrecheckToken(request.precheckToken, {
    sub: precheckSubject(principal), request_hash: businessRequestHash(request), exp: 0,
  })
  if (!valid) throw new OpenApiError('PRECHECK_EXPIRED', '预检查令牌无效或已过期', 409)
}
