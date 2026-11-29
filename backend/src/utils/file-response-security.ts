/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */
import type { Context } from 'hono'

/** 允许浏览器内联展示的媒体类型；其余文件一律按二进制附件下发。 */
const INLINE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-m4v',
  'audio/mpeg',
  'audio/wav',
  'audio/mp4',
  'audio/aac',
])

export function isInlineMediaType(contentType: string): boolean {
  return INLINE_MIME_TYPES.has(contentType.split(';', 1)[0].trim().toLowerCase())
}

/** 统一静态与签名文件响应安全头，不改变 Range/206 处理。 */
export function applyFileResponseSecurity(c: Context, contentType: string): string {
  c.header('X-Content-Type-Options', 'nosniff')
  if (isInlineMediaType(contentType)) return contentType
  c.header('Content-Type', 'application/octet-stream')
  c.header('Content-Disposition', 'attachment')
  return 'application/octet-stream'
}
