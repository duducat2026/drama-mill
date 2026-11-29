/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** U8 任务预算：统一估算媒体/非媒体任务，并在创建或重试时原子预留。 */
import { eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { parseTaskParams, type SysTaskRecord } from './generation-shared.js'
import { resolveWorkspaceAttribution, pricingUserId, type WorkspaceAttribution } from './workspace-attribution.js'
import { estimateImageCost, estimateTokenCost, estimateTtsCost, estimateVideoCost } from './cost-estimate.js'
import { reserveWorkspaceCost } from './workspace-costs.js'
import { releaseTaskReservations } from './workspace-reservations.js'
import { reserveWorkspaceStorage, type WorkspaceDbTransaction } from './workspace-quota.js'
import {
  estimateImageStorageBytes, estimateTtsStorageBytes, estimateVideoStorageBytes,
  normalizeBytes, normalizeMoney, writeWorkspaceReservation,
} from '../utils/workspace-usage-math.js'

export interface TaskBudgetInput {
  type: string
  provider?: string | null
  model?: string | null
  userId?: number | null
  params: Record<string, unknown>
}

export interface TaskUsageEstimate {
  storageBytes: number
  costCny: number
  priceMissing: boolean
}

export function inheritsRemakeReservation(params: Record<string, unknown>): boolean {
  const remake = params.u5Remake
  return !!remake && typeof remake === 'object' && Number((remake as Record<string, unknown>).parentTaskId) > 0
}

export async function estimateTaskUsage(
  attribution: WorkspaceAttribution,
  input: TaskBudgetInput,
): Promise<TaskUsageEstimate> {
  const userId = pricingUserId(attribution, input.userId)
  const params = input.params
  if (input.type === 'image') {
    const cost = await estimateImageCost({ provider: input.provider, model: input.model || '', userId })
    return { storageBytes: estimateImageStorageBytes(params.size), costCny: cost.cost, priceMissing: cost.missing }
  }
  if (input.type === 'video') {
    const seconds = Number(params.duration) || 5
    const cost = await estimateVideoCost({
      provider: input.provider, model: input.model || '', count: 1, seconds, userId,
    })
    return {
      storageBytes: estimateVideoStorageBytes(params.resolution, seconds),
      costCny: cost.cost,
      priceMissing: cost.missing,
    }
  }
  if (input.type === 'translate') {
    const cost = await estimateTokenCost({
      provider: input.provider, model: input.model || '', userId,
      inputTokens: Number(params.estimatedInputTokens) || 0,
      outputTokens: Number(params.estimatedOutputTokens) || 0,
    })
    return { storageBytes: 0, costCny: cost.cost, priceMissing: cost.missing }
  }
  if (input.type === 'tts') {
    const chars = Number(params.estimatedChars) || Number(params.chars) || 0
    const cost = await estimateTtsCost({ provider: input.provider, model: input.model || '', chars, userId })
    return { storageBytes: estimateTtsStorageBytes(chars), costCny: cost.cost, priceMissing: cost.missing }
  }
  if (input.type === 'remake') {
    const generation = params.generation && typeof params.generation === 'object'
      ? params.generation as Record<string, unknown> : {}
    const count = Array.isArray(params.shotIds) ? params.shotIds.length : 1
    const seconds = Number(generation.duration) || 5
    const cost = await estimateVideoCost({
      provider: input.provider, model: input.model || String(generation.model || ''), count, seconds, userId,
    })
    return {
      storageBytes: estimateVideoStorageBytes(generation.resolution, seconds) * count,
      costCny: cost.cost,
      priceMissing: cost.missing,
    }
  }
  return { storageBytes: 0, costCny: 0, priceMissing: true }
}

export async function reserveTaskUsage(
  tx: WorkspaceDbTransaction,
  attribution: WorkspaceAttribution,
  input: TaskBudgetInput,
): Promise<Record<string, unknown>> {
  if (!attribution.workspaceId || inheritsRemakeReservation(input.params)) return input.params
  const estimate = await estimateTaskUsage(attribution, input)
  const storageBytes = normalizeBytes(estimate.storageBytes)
  const costCny = normalizeMoney(estimate.costCny)
  await reserveWorkspaceStorage(tx, attribution.workspaceId, storageBytes)
  await reserveWorkspaceCost(tx, attribution.workspaceId, costCny, estimate.priceMissing)
  return writeWorkspaceReservation(input.params, {
    workspaceId: attribution.workspaceId,
    storageBytes,
    costCny,
    storageReleased: false,
    costReleased: false,
  })
}

/** 失败重试会重新发起付费调用：先幂等释放旧标记，再重新预留。 */
export async function renewMediaTaskReservation(
  record: SysTaskRecord,
  updates: Partial<typeof schema.sysTask.$inferInsert>,
): Promise<boolean> {
  const attribution = await resolveWorkspaceAttribution(record)
  return db.transaction(async (tx) => {
    const released = await releaseTaskReservations(tx, record.id, 'all', 'failed')
    if (!released) return false
    const params = await reserveTaskUsage(tx, attribution, {
      type: record.type,
      provider: record.provider,
      model: record.model,
      userId: record.userId,
      params: parseTaskParams(released.params),
    })
    const [result] = await tx.update(schema.sysTask).set({ ...updates, params: JSON.stringify(params) })
      .where(eq(schema.sysTask.id, record.id))
    return (result?.affectedRows ?? 0) > 0
  })
}
