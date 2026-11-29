/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { and, count, eq, inArray, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { OpenApiError } from './open-api-errors.js'

export async function consumeRateLimit(apiKeyId: number, limit: number): Promise<number> {
  const windowStart = new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString()
  await db.insert(schema.apiKeyRateWindows)
    .values({ apiKeyId, windowStart, requestCount: 1 })
    .onDuplicateKeyUpdate({ set: { requestCount: sql`request_count + 1` } })
  const [row] = await db.select({ requestCount: schema.apiKeyRateWindows.requestCount })
    .from(schema.apiKeyRateWindows)
    .where(and(eq(schema.apiKeyRateWindows.apiKeyId, apiKeyId), eq(schema.apiKeyRateWindows.windowStart, windowStart)))
  return row?.requestCount || 0
}

export function rateLimitRetryAfter(): number {
  return Math.max(1, 60 - Math.floor((Date.now() % 60_000) / 1000))
}

export async function assertRateLimit(apiKeyId: number, limit: number): Promise<void> {
  const used = await consumeRateLimit(apiKeyId, limit)
  if (used > limit) {
    throw new OpenApiError('RATE_LIMITED', '请求过于频繁', 429, { retry_after: rateLimitRetryAfter() })
  }
}

export async function assertActiveJobLimit(apiKeyId: number | null, maxActiveJobs: number): Promise<void> {
  if (apiKeyId == null) return
  const [row] = await db.select({ value: count() }).from(schema.openJobs)
    .where(and(eq(schema.openJobs.apiKeyId, apiKeyId), inArray(schema.openJobs.status, ['queued', 'running'])))
  if ((row?.value || 0) >= maxActiveJobs) {
    throw new OpenApiError('RATE_LIMITED', '在途作业已达上限', 429)
  }
}
