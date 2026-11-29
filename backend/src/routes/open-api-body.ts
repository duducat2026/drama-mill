/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import type { Context } from 'hono'
import { invalidRequest } from '../services/open-api-errors.js'
import type { OpenJobKind } from '../services/open-api-types.js'

export async function readOpenApiJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json()
  } catch {
    invalidRequest('请求体必须为合法 JSON')
  }
}

export function extractOpenJobKind(body: unknown): { kind: OpenJobKind; payload: Record<string, unknown> } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalidRequest('请求体必须为 JSON 对象')
  const { kind, ...payload } = body as Record<string, unknown>
  if (kind !== 'image' && kind !== 'video') invalidRequest('kind 必须为 image 或 video')
  return { kind, payload }
}
