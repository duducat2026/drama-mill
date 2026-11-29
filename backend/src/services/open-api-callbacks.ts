/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { and, asc, eq, isNull, lte, or } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { resolvePublicAddresses, postPinnedHttps, validateCallbackUrl } from '../utils/open-api-callback-url.js'
import { signCallbackBody } from '../utils/open-api-signature.js'
import { callbackSecretFor } from './open-api-keys.js'

const RETRY_DELAYS_MS = [30_000, 120_000, 600_000, 3_600_000, 21_600_000]
const MAX_ATTEMPTS = 6

type CallbackRow = {
  event: typeof schema.openJobEvents.$inferSelect
  job: typeof schema.openJobs.$inferSelect
  key: typeof schema.apiKeys.$inferSelect
}

function safeDeliveryError(err: unknown): string {
  const message = err instanceof Error ? err.message : ''
  if (/HTTP\s+\d{3}/.test(message)) return message.slice(0, 120)
  if (/超时/.test(message)) return '回调投递超时'
  return '回调投递失败'
}

async function markDead(event: typeof schema.openJobEvents.$inferSelect, message: string) {
  await db.update(schema.openJobEvents).set({
    status: 'dead', attemptCount: MAX_ATTEMPTS, lastError: message.slice(0, 500),
  }).where(eq(schema.openJobEvents.id, event.id))
}

async function scheduleFailure(event: typeof schema.openJobEvents.$inferSelect, message: string) {
  const attemptCount = event.attemptCount + 1
  if (attemptCount >= MAX_ATTEMPTS) {
    await db.update(schema.openJobEvents).set({
      status: 'dead', attemptCount, lastError: message.slice(0, 500),
    }).where(eq(schema.openJobEvents.id, event.id))
    return
  }
  const delay = RETRY_DELAYS_MS[Math.min(event.attemptCount, RETRY_DELAYS_MS.length - 1)]
  await db.update(schema.openJobEvents).set({
    status: 'pending', attemptCount, lastError: message.slice(0, 500),
    nextAttemptAt: new Date(Date.now() + delay).toISOString(),
  }).where(eq(schema.openJobEvents.id, event.id))
}

async function deliver(row: CallbackRow) {
  const { event, job, key } = row
  if (!job.notifyAddress) return scheduleFailure(event, '回调地址缺失')
  if (key.revokedAt || (key.expiresAt && Date.parse(key.expiresAt) <= Date.now())) {
    await markDead(event, 'API Key 已失效')
    return
  }
  try {
    const url = validateCallbackUrl(job.notifyAddress)
    const addresses = await resolvePublicAddresses(url.hostname)
    const timestamp = String(Math.floor(Date.now() / 1000))
    const signature = signCallbackBody(timestamp, event.payloadJson, callbackSecretFor(key))
    const status = await postPinnedHttps(url, addresses, event.payloadJson, {
      'content-type': 'application/json',
      'x-dramamill-event-id': event.eventId,
      'x-dramamill-timestamp': timestamp,
      'x-dramamill-signature': `v1=${signature}`,
    })
    if (status < 200 || status >= 300) throw new Error(`HTTP ${status}`)
    await db.update(schema.openJobEvents).set({
      status: 'delivered', deliveredAt: now(), lastError: null,
    }).where(eq(schema.openJobEvents.id, event.id))
  } catch (err) {
    await scheduleFailure(event, safeDeliveryError(err))
  }
}

export async function deliverOpenJobCallbacksOnce() {
  const rows = await db.select({ event: schema.openJobEvents, job: schema.openJobs, key: schema.apiKeys })
    .from(schema.openJobEvents)
    .innerJoin(schema.openJobs, eq(schema.openJobs.id, schema.openJobEvents.jobId))
    .innerJoin(schema.apiKeys, eq(schema.apiKeys.id, schema.openJobs.apiKeyId))
    .where(and(eq(schema.openJobEvents.status, 'pending'), lte(schema.openJobEvents.nextAttemptAt, now())))
    .orderBy(asc(schema.openJobEvents.nextAttemptAt)).limit(20)
  for (const row of rows) await deliver(row)
}

function jobScopeCondition(workspaceId: number | null | undefined, workspaceType: 'personal' | 'team' | null | undefined) {
  if (workspaceId == null) return isNull(schema.openJobs.workspaceId)
  return workspaceType === 'personal'
    ? or(eq(schema.openJobs.workspaceId, workspaceId), isNull(schema.openJobs.workspaceId))!
    : eq(schema.openJobs.workspaceId, workspaceId)
}

export async function listCallbackEvents(userId: number, status = 'dead', workspaceId?: number | null, workspaceType?: 'personal' | 'team' | null) {
  const rows = await db.select({ event: schema.openJobEvents, job: schema.openJobs })
    .from(schema.openJobEvents)
    .innerJoin(schema.openJobs, eq(schema.openJobs.id, schema.openJobEvents.jobId))
    .where(and(
      eq(schema.openJobs.userId, userId),
      jobScopeCondition(workspaceId, workspaceType),
      eq(schema.openJobEvents.status, status),
    ))
    .orderBy(asc(schema.openJobEvents.createdAt)).limit(100)
  return rows.map(({ event, job }) => ({
    event_id: event.eventId,
    event_type: event.eventType,
    job_id: job.jobId,
    status: event.status,
    attempt_count: event.attemptCount,
    last_error: event.lastError,
    created_at: event.createdAt,
    delivered_at: event.deliveredAt,
  }))
}

export async function replayCallbackEvent(userId: number, eventId: string, workspaceId?: number | null, workspaceType?: 'personal' | 'team' | null): Promise<boolean> {
  const [row] = await db.select({ id: schema.openJobEvents.id }).from(schema.openJobEvents)
    .innerJoin(schema.openJobs, eq(schema.openJobs.id, schema.openJobEvents.jobId))
    .where(and(
      eq(schema.openJobEvents.eventId, eventId),
      eq(schema.openJobEvents.status, 'dead'),
      eq(schema.openJobs.userId, userId),
      jobScopeCondition(workspaceId, workspaceType),
    ))
  if (!row) return false
  await db.update(schema.openJobEvents).set({
    status: 'pending', attemptCount: 0, nextAttemptAt: now(), lastError: null,
  }).where(eq(schema.openJobEvents.id, row.id))
  return true
}

let callbackTimer: NodeJS.Timeout | null = null
let delivering = false

async function tick() {
  if (delivering) return
  delivering = true
  try {
    await deliverOpenJobCallbacksOnce()
  } catch (err) {
    console.error('[open-api-callback] 投递扫描失败:', (err as Error).message)
  } finally {
    delivering = false
  }
}

export function startOpenJobCallbackWorker() {
  if (callbackTimer) return
  const interval = Math.max(1000, Number(process.env.OPEN_CALLBACK_WORKER_INTERVAL_MS || 5000))
  void tick()
  callbackTimer = setInterval(tick, interval)
  callbackTimer.unref()
}

export function stopOpenJobCallbackWorker() {
  if (callbackTimer) clearInterval(callbackTimer)
  callbackTimer = null
}
