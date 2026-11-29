/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 重制费用：服务端按真实模型与逐镜时长重估，确认和快照不一致均拒绝。 */
import { eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { estimateVideoBatch } from './cost-estimate.js'
import { OverseasError } from './overseas-errors.js'
import { estimateSnapshotMatches, type RemakeCostSnapshot } from './remake-protocol.js'

export interface RemakeCostInput {
  provider: string | null
  model: string
  durations: number[]
  userId: number | null
}

export async function estimateRemakeCost(input: RemakeCostInput) {
  if (!input.durations.length) throw new OverseasError('INVALID_REMAKE_CONFIG', '没有可重制的分镜', 400)
  const estimates = await Promise.all(input.durations.map((seconds) => estimateVideoBatch({
    provider: input.provider,
    model: input.model,
    count: 1,
    seconds,
    userId: input.userId,
  })))
  const missing = estimates.some((estimate) => estimate.missing)
  const sum = (pick: (estimate: typeof estimates[number]) => number | null) => {
    if (missing) return null
    return Math.round(estimates.reduce((total, estimate) => total + (pick(estimate) || 0), 0) * 100) / 100
  }
  const snapshot: RemakeCostSnapshot = {
    provider: input.provider,
    model: input.model,
    count: input.durations.length,
    seconds: Math.round(input.durations.reduce((total, seconds) => total + seconds, 0) * 1000) / 1000,
    user_price: sum((estimate) => estimate.userPrice),
    list_price: sum((estimate) => estimate.listPrice),
    missing,
    billing_type: estimates.find((estimate) => estimate.billingType)?.billingType || null,
  }
  const [user] = input.userId == null ? [] : await db.select({ threshold: schema.users.agentConfirmThreshold })
    .from(schema.users).where(eq(schema.users.id, input.userId)).limit(1)
  const threshold = input.userId == null ? 10 : user?.threshold ?? 10
  return {
    ...snapshot,
    threshold,
    over_threshold: snapshot.user_price != null && snapshot.user_price > threshold,
  }
}

export function confirmRemakeCost(input: { confirmed?: unknown; estimate?: unknown; estimate_snapshot?: unknown }, actual: ReturnType<typeof estimateRemakeCost> extends Promise<infer T> ? T : never) {
  if (input.confirmed !== true) throw new OverseasError('COST_CONFIRMATION_REQUIRED', '请确认费用预估后再生成', 400)
  const expected = input.estimate ?? input.estimate_snapshot
  if (!expected || !estimateSnapshotMatches(expected, actual)) {
    throw new OverseasError('ESTIMATE_CHANGED', '费用预估已变化，请重新确认', 409, actual)
  }
  return actual
}
