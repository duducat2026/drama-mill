/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import type { Context } from 'hono'

export class OpenApiError extends Error {
  constructor(public code: string, message: string, public status = 400, public details?: unknown) {
    super(message)
  }
}

export function openApiErrorResponse(c: Context, err: unknown, requestId: string) {
  const known = err instanceof OpenApiError
    ? err
    : new OpenApiError('INTERNAL_ERROR', '服务暂时不可用', 500)
  if (!known || known.status >= 500) console.error('[open-api]', requestId, err)
  if (known.code === 'RATE_LIMITED' && known.details && typeof known.details === 'object' && 'retry_after' in known.details) {
    c.header('Retry-After', String((known.details as { retry_after: unknown }).retry_after))
  }
  return c.json({
    request_id: requestId,
    error: { code: known.code, message: known.message, details: known.details ?? null },
  }, known.status as any)
}

export function invalidRequest(message: string, details?: unknown): never {
  throw new OpenApiError('INVALID_REQUEST', message, 400, details)
}
