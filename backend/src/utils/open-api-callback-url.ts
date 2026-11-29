/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import https from 'https'
import net from 'net'
import { lookup } from 'dns/promises'
import { OpenApiError } from '../services/open-api-errors.js'

function allowedHosts(): Set<string> {
  return new Set((process.env.OPEN_CALLBACK_ALLOWED_HOSTS || '')
    .split(',').map(item => item.trim().toLowerCase()).filter(Boolean))
}

const blockedIpv6 = new net.BlockList()
blockedIpv6.addSubnet('::', 96, 'ipv6')
blockedIpv6.addSubnet('::ffff:0:0', 96, 'ipv6')
blockedIpv6.addSubnet('64:ff9b::', 96, 'ipv6')
blockedIpv6.addSubnet('64:ff9b:1::', 48, 'ipv6')
blockedIpv6.addSubnet('100::', 64, 'ipv6')
blockedIpv6.addSubnet('2001::', 32, 'ipv6')
blockedIpv6.addSubnet('2001:db8::', 32, 'ipv6')
blockedIpv6.addSubnet('2002::', 16, 'ipv6')
blockedIpv6.addSubnet('fc00::', 7, 'ipv6')
blockedIpv6.addSubnet('fe80::', 10, 'ipv6')
blockedIpv6.addSubnet('fec0::', 10, 'ipv6')
blockedIpv6.addSubnet('ff00::', 8, 'ipv6')

export function validateCallbackUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new OpenApiError('INVALID_REQUEST', '回调地址格式无效')
  }
  if (url.protocol !== 'https:' || (url.port !== '' && url.port !== '443') || url.username || url.password || url.hash) {
    throw new OpenApiError('INVALID_REQUEST', '回调地址必须为 HTTPS 443，且不得包含凭据或片段')
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!allowedHosts().has(host)) throw new OpenApiError('INVALID_REQUEST', '回调主机不在允许清单中')
  return url
}

export function isPublicAddress(address: string): boolean {
  const value = address.toLowerCase().split('%')[0].replace(/^\[|\]$/g, '')
  if (net.isIPv4(value)) {
    const [a, b] = value.split('.').map(Number)
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false
    if (a === 100 && b >= 64 && b <= 127) return false
    if (a === 169 && b === 254) return false
    if (a === 172 && b >= 16 && b <= 31) return false
    if (a === 192 && (b === 168 || b === 0 || b === 2)) return false
    if (a === 198 && (b === 18 || b === 19 || b === 51)) return false
    if (a === 203 && b === 0) return false
    return true
  }
  if (!net.isIPv6(value)) return false
  return !blockedIpv6.check(value, 'ipv6')
}

export async function resolvePublicAddresses(hostname: string): Promise<string[]> {
  const rows = await lookup(hostname, { all: true, verbatim: true })
  if (!rows.length || rows.some(row => !isPublicAddress(row.address))) {
    throw new OpenApiError('INVALID_REQUEST', '回调主机解析到非公网地址')
  }
  return rows.map(row => row.address)
}

export function pinnedLookup(address: string) {
  const family = net.isIPv6(address) ? 6 : 4
  type LookupCallback = (err: Error | null, address?: string | Array<{ address: string; family: number }>, family?: number) => void
  return (_hostname: string, options: unknown, callback?: LookupCallback) => {
    const done = (typeof options === 'function' ? options : callback) as LookupCallback | undefined
    if (!done) return
    const lookupOptions = typeof options === 'object' && options
      ? options as { all?: boolean; family?: number }
      : {}
    if (lookupOptions.family && lookupOptions.family !== family) {
      done(new Error('回调地址 IP 族不匹配'))
    } else if (lookupOptions.all) {
      done(null, [{ address, family }])
    } else {
      done(null, address, family)
    }
  }
}

export function postPinnedHttps(
  url: URL,
  addresses: string[],
  body: string,
  headers: Record<string, string>,
): Promise<number> {
  const address = addresses[0]
  if (!address) return Promise.reject(new Error('回调地址无可用 IP'))
  return new Promise((resolve, reject) => {
    const request = https.request(url.toString(), {
      method: 'POST',
      headers: { ...headers, host: url.host },
      servername: url.hostname,
      lookup: pinnedLookup(address) as any,
    }, response => {
      response.resume()
      response.on('end', () => resolve(response.statusCode || 0))
    })
    request.setTimeout(10_000, () => request.destroy(new Error('回调投递超时')))
    request.on('error', reject)
    request.end(body)
  })
}
