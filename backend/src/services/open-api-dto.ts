/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import type { schema } from '../db/index.js'

export type OpenJobRow = typeof schema.openJobs.$inferSelect
export type OpenOutputRow = typeof schema.openOutputs.$inferSelect

export interface OpenJobUsage {
  amount: number
  currency: 'CNY'
  price_missing: boolean
}

function parseUserData(raw: string | null): unknown {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function publicJobStatus(status: string): 'queued' | 'running' | 'succeeded' | 'failed' {
  return status === 'dispatching' ? 'queued' : status as 'queued' | 'running' | 'succeeded' | 'failed'
}

export function openOutputDto(output: OpenOutputRow, publicJobId: string, source: string) {
  return {
    output_id: output.outputId,
    kind: output.kind,
    mime_type: output.mimeType,
    size_bytes: output.sizeBytes,
    sha256: output.sha256,
    content_url: source === 'playground'
      ? `/api/v1/playground/jobs/${publicJobId}/outputs/${output.outputId}/content`
      : `/open/v1/jobs/${publicJobId}/outputs/${output.outputId}/content`,
    created_at: output.createdAt,
  }
}

export function openJobDto(job: OpenJobRow, outputs: OpenOutputRow[] = [], usage: OpenJobUsage | null = null) {
  return {
    job_id: job.jobId,
    status: publicJobStatus(job.status),
    kind: job.kind,
    client_token: job.clientToken,
    user_data: parseUserData(job.userDataJson),
    provider: job.provider,
    model: job.model,
    error: job.errorCode
      ? { code: job.errorCode, message: job.errorMessage || '生成失败' }
      : null,
    outputs: outputs.map(output => openOutputDto(output, job.jobId, job.source)),
    usage,
    created_at: job.createdAt,
    updated_at: job.updatedAt,
    completed_at: job.completedAt,
  }
}
