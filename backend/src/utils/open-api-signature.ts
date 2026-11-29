/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import {
  createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual,
} from 'crypto'

function requiredSecret(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} 未配置`)
  return value
}

export function newOpenApiKey(): { fullKey: string; prefix: string } {
  const fullKey = `dm_${randomBytes(32).toString('base64url')}`
  return { fullKey, prefix: fullKey.slice(0, 12) }
}

export function hashOpenApiKey(fullKey: string): string {
  return createHmac('sha256', requiredSecret('OPEN_API_HASH_SECRET')).update(fullKey).digest('hex')
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    const input = value as Record<string, unknown>
    return Object.keys(input).sort().reduce<Record<string, unknown>>((out, key) => {
      if (input[key] !== undefined) out[key] = canonical(input[key])
      return out
    }, {})
  }
  return value
}

export function openApiRequestHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')
}

interface PrecheckClaims {
  sub: string
  request_hash: string
  exp: number
}

export function signPrecheckToken(claims: PrecheckClaims): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  const signature = createHmac('sha256', requiredSecret('OPEN_API_HASH_SECRET')).update(payload).digest('base64url')
  return `${payload}.${signature}`
}

export function verifyPrecheckToken(token: string, claims: PrecheckClaims): boolean {
  const parts = token.split('.')
  if (parts.length !== 2) return false
  const [payload, signature] = parts
  if (!payload || !signature) return false
  const expected = createHmac('sha256', requiredSecret('OPEN_API_HASH_SECRET')).update(payload).digest()
  const actual = Buffer.from(signature, 'base64url')
  // base64url 解码会忽略末尾非法字符；必须要求规范编码完全一致，堵住改签名尾字符仍解码为同一字节的绕过
  if (actual.toString('base64url') !== signature) return false
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return false
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString()) as PrecheckClaims
    return parsed.sub === claims.sub && parsed.request_hash === claims.request_hash && parsed.exp >= Math.floor(Date.now() / 1000)
  } catch {
    return false
  }
}

export function signCallbackBody(timestamp: string, body: string, secret: string): string {
  return createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')
}

export function safeHexEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, 'hex')
  const b = Buffer.from(right, 'hex')
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b)
}

export function encryptCallbackSecret(secret: string): string {
  const key = createHash('sha256').update(requiredSecret('OPEN_CALLBACK_SECRET_KEY')).digest()
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `v1.${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`
}

export function decryptCallbackSecret(payload: string): string {
  const parts = payload.split('.')
  if (parts.length !== 4) throw new Error('回调密钥密文无效')
  const [version, ivText, tagText, dataText] = parts
  if (version !== 'v1' || !ivText || !tagText || !dataText) throw new Error('回调密钥密文无效')
  const key = createHash('sha256').update(requiredSecret('OPEN_CALLBACK_SECRET_KEY')).digest()
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivText, 'base64url'))
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'))
  return Buffer.concat([decipher.update(Buffer.from(dataText, 'base64url')), decipher.final()]).toString('utf8')
}
