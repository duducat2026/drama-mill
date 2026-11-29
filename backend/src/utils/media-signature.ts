/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** U8 私有媒体短时签名；payload 绑定媒体、用户、工作室、项目与实时权限版本。 */
import { createHmac, timingSafeEqual } from 'crypto'

export interface MediaSignatureClaims {
  mid: number
  uid: number
  wid: number
  pid: number
  exp: number
  mv: number
  pv: number
}

export type MediaSignatureInput = Omit<MediaSignatureClaims, 'exp'>
export const MEDIA_SIGNATURE_TTL_SECONDS = 300

function signingSecret(): string {
  const secret = process.env.MEDIA_SIGNING_SECRET || process.env.WORKSPACE_MEDIA_SECRET
  if (!secret) throw new Error('MEDIA_SIGNING_SECRET 未配置')
  return secret
}

function validClaims(value: MediaSignatureClaims): boolean {
  return [value.mid, value.uid, value.wid, value.pid, value.exp, value.mv, value.pv]
    .every(Number.isSafeInteger) && value.mid > 0 && value.uid > 0 && value.wid > 0
    && value.pid >= 0 && value.mv > 0 && value.pv >= 0
}

function signatureFor(payload: string): Buffer {
  return createHmac('sha256', signingSecret()).update(payload).digest()
}

export function signMediaToken(input: MediaSignatureInput, ttlSeconds = MEDIA_SIGNATURE_TTL_SECONDS): string {
  if (!Number.isInteger(ttlSeconds)) throw new Error('媒体签名有效期必须为整数秒')
  const claims: MediaSignatureClaims = {
    mid: input.mid,
    uid: input.uid,
    wid: input.wid,
    pid: input.pid ?? 0,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    mv: input.mv,
    pv: input.pv ?? 0,
  }
  if (!validClaims(claims)) throw new Error('媒体签名参数无效')
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  return `${payload}.${signatureFor(payload).toString('base64url')}`
}

export function verifyMediaToken(token: string): MediaSignatureClaims | null {
  const parts = String(token || '').split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null
  const [payload, signature] = parts
  const actual = Buffer.from(signature, 'base64url')
  if (actual.toString('base64url') !== signature) return null
  const expected = signatureFor(payload)
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as MediaSignatureClaims
    if (!validClaims(claims) || claims.exp <= Math.floor(Date.now() / 1000)) return null
    return claims
  } catch {
    return null
  }
}

export function mediaContentPath(mediaId: number, token: string): string {
  return `/api/v1/media/${mediaId}/content?token=${encodeURIComponent(token)}`
}
