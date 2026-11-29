/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { randomUUID } from 'crypto'
import type { db } from '../db/index.js'
import { schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { openJobDto, type OpenJobRow, type OpenOutputRow } from './open-api-dto.js'

export type OpenApiTx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export async function insertTerminalEvent(
  tx: OpenApiTx,
  job: OpenJobRow,
  outputs: OpenOutputRow[],
) {
  if (!job.apiKeyId || !job.notifyAddress || !['succeeded', 'failed'].includes(job.status)) return
  const eventId = randomUUID()
  const eventType = job.status === 'succeeded' ? 'job.succeeded' : 'job.failed'
  const timestamp = now()
  await tx.insert(schema.openJobEvents).values({
    eventId,
    jobId: job.id,
    eventType,
    payloadJson: JSON.stringify({
      event_id: eventId,
      event_type: eventType,
      occurred_at: job.completedAt || timestamp,
      job: openJobDto(job, outputs),
    }),
    status: 'pending',
    attemptCount: 0,
    nextAttemptAt: timestamp,
    createdAt: timestamp,
  })
}
