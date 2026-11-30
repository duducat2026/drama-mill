/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * 操作审计中间件 — 记录所有用户/管理员的写操作（POST/PUT/DELETE）
 * 响应完成后异步落库，不阻塞主流程；敏感字段（密码/密钥）脱敏
 */
import type { Context, Next } from 'hono'
import { db, schema } from '../db/index.js'
import { redactRequestPath } from './logger.js'
import { isPromptKey, promptMetadata } from '../utils/prompt-metadata.js'
import { now } from '../utils/response.js'

/** 脱敏：凭证、回调地址与 U5 台词/译文正文一律替换为 *** */
const SENSITIVE_KEY = /api_?key|authorization|password|token|secret|notify_?address|invite_token|media_signature|signing_secret/i
const TEXT_KEY = /^(text|source_text|audio_text)$/

function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[depth-limit]'
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1))
  if (!value || typeof value !== 'object') {
    if (typeof value === 'string' && /\/api\/v1\/media\/\d+\/content\?/.test(value)) return '[signed-media-url]'
    return typeof value === 'string' && value.length > 500 ? value.slice(0, 500) + '…' : value
  }
  const output: Record<string, unknown> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY.test(key) || TEXT_KEY.test(key)) {
      output[key] = '***'
    } else if (isPromptKey(key)) {
      output[key] = typeof item === 'string' ? promptMetadata(item) : '***'
    } else {
      output[key] = redactValue(item, depth + 1)
    }
  }
  return output
}

export function redactDetail(raw: string): string {
  try {
    return JSON.stringify(redactValue(JSON.parse(raw))).slice(0, 2000)
  } catch {
    return '[invalid-json]'
  }
}

export async function auditMiddleware(c: Context, next: Next) {
  const method = c.req.method
  if (!['POST', 'PUT', 'DELETE'].includes(method)) return next()
  const requestPath = c.req.path
  if (!requestPath.startsWith('/api/v1')) return next()
  const path = redactRequestPath(requestPath)
  const canvasRequest = requestPath.startsWith('/api/v1/canvas/')
  if (canvasRequest && (method === 'PUT' || requestPath.endsWith('/reconcile'))) return next()

  // 必须在下游读取 body 前克隆，否则 JSON 路由的审计正文会变成 null。
  let detailPromise: Promise<string | null> | null = null
  let fallbackDetail: string | null = canvasRequest ? '[canvas payload omitted]' : null
  try {
    const contentType = c.req.header('content-type') || ''
    if (contentType.includes('application/json')) {
      if (!canvasRequest) {
        const clone = c.req.raw.clone()
        detailPromise = clone.text().then((raw) => redactDetail(raw)).catch(() => null)
      }
    } else if (contentType.includes('multipart/form-data')) {
      fallbackDetail = '[file upload]'
    }
  } catch { /* body 不可读时仅记录路径 */ }

  await next()

  const detail = detailPromise ? await detailPromise : fallbackDetail

  const user = c.get('user')
  try {
    await db.insert(schema.auditLogs).values({
      userId: user?.id ?? null,
      workspaceId: c.get('workspace')?.id ?? null,
      username: user?.username ?? null,
      role: user?.role ?? null,
      method,
      path,
      action: `${method} ${path.replace(/^\/api\/v1/, '')}`,
      detail,
      ip: c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('x-real-ip') || '',
      status: c.res.status,
      createdAt: now(),
    })
  } catch (err) {
    console.warn('[audit] 审计写入失败:', (err as Error).message)
  }
}
