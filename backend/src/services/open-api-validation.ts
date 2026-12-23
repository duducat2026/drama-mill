/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { OpenApiError, invalidRequest } from './open-api-errors.js'
import type { NormalizedOpenRequest, OpenJobKind } from './open-api-types.js'
import { validateCallbackUrl } from '../utils/open-api-callback-url.js'
import { openApiRequestHash } from '../utils/open-api-signature.js'

const COMMON = new Set([
  'client_token', 'model', 'prompt', 'user_data', 'notify_address', 'precheck_token',
])
const IMAGE = new Set(['size', 'reference_images'])
const VIDEO = new Set([
  'duration', 'aspect_ratio', 'resolution', 'image_url', 'first_frame_url', 'last_frame_url',
  'reference_image_urls', 'reference_video_urls', 'reference_audio_urls', 'generate_audio',
])

function objectBody(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) invalidRequest('请求体必须为 JSON 对象')
  return raw as Record<string, unknown>
}

function assertKnownFields(body: Record<string, unknown>, extra: Set<string>) {
  const unknown = Object.keys(body).filter(key => !COMMON.has(key) && !extra.has(key))
  if (unknown.length) invalidRequest('存在未知字段', { fields: unknown })
}

function httpsUrl(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length > 2048) invalidRequest(`${field} 必须为 HTTPS URL`)
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password) invalidRequest(`${field} 必须为无凭据的 HTTPS URL`)
    return url.toString()
  } catch (err) {
    if (err instanceof OpenApiError) throw err
    invalidRequest(`${field} 格式无效`)
  }
}

/** 参考素材地址：无凭据 HTTPS URL，或平台本地 static 路径（提交时复核归属，服务端归一化为 base64/公网地址） */
function refUrl(value: unknown, field: string): string {
  if (typeof value === 'string' && /^\/?static\//.test(value.trim())) {
    const raw = value.trim()
    if (raw.length > 512) invalidRequest(`${field} 路径过长`)
    return raw.startsWith('/') ? raw : `/${raw}`
  }
  return httpsUrl(value, field)
}

function urlList(value: unknown, field: string): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 10) invalidRequest(`${field} 必须为不超过 10 项的数组`)
  return value.map(item => refUrl(item, field))
}

function stringValue(value: unknown, field: string, max: number): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.length > max) invalidRequest(`${field} 格式无效`)
  return value
}

export function normalizeOpenApiRequest(
  kind: OpenJobKind,
  raw: unknown,
  requireClientToken = true,
): NormalizedOpenRequest {
  const body = objectBody(raw)
  assertKnownFields(body, kind === 'image' ? IMAGE : VIDEO)
  if (typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.trim().length > 8000) {
    invalidRequest('prompt 必填且不超过 8000 字符')
  }
  let clientToken: string | undefined
  if (body.client_token !== undefined) {
    if (typeof body.client_token !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(body.client_token)) {
      invalidRequest('client_token 必须为 8-128 位安全字符')
    }
    clientToken = body.client_token
  } else if (requireClientToken) {
    invalidRequest('client_token 必填')
  }
  const model = stringValue(body.model, 'model', 256)
  let notifyAddress: string | undefined
  if (body.notify_address !== undefined && body.notify_address !== '') {
    if (typeof body.notify_address !== 'string') invalidRequest('notify_address 必须为字符串')
    notifyAddress = validateCallbackUrl(body.notify_address).toString()
  }
  let userData: unknown
  if (body.user_data !== undefined) {
    userData = body.user_data
    try {
      if (Buffer.byteLength(JSON.stringify(userData)) > 4096) invalidRequest('user_data 不得超过 4KB')
    } catch (err) {
      if (err instanceof OpenApiError) throw err
      invalidRequest('user_data 必须为可序列化 JSON')
    }
  }
  const params: Record<string, unknown> = {}
  if (kind === 'image') {
    const size = stringValue(body.size, 'size', 32) || '1920x1080'
    if (!/^\d{2,5}x\d{2,5}$/.test(size)) invalidRequest('size 格式无效')
    params.size = size
    params.reference_images = urlList(body.reference_images, 'reference_images')
  } else {
    const duration = body.duration === undefined ? 5 : body.duration
    // 平台上限 = happywan 单次生成上限 45 秒；具体模型仍由适配器按能力区间钳制
    if (typeof duration !== 'number' || !Number.isInteger(duration) || duration < 1 || duration > 45) invalidRequest('duration 必须为 1-45 的整数')
    const aspectRatio = stringValue(body.aspect_ratio, 'aspect_ratio', 16) || '16:9'
    if (!['16:9', '9:16', '1:1', '4:3', '3:4'].includes(aspectRatio)) invalidRequest('aspect_ratio 不支持')
    const resolution = stringValue(body.resolution, 'resolution', 16) || '720p'
    if (!['480p', '720p', '1080p', '2K'].includes(resolution)) invalidRequest('resolution 不支持')
    if (body.generate_audio !== undefined && typeof body.generate_audio !== 'boolean') invalidRequest('generate_audio 必须为布尔值')
    params.duration = duration
    params.aspect_ratio = aspectRatio
    params.resolution = resolution
    params.generate_audio = body.generate_audio !== false
    params.reference_image_urls = urlList(body.reference_image_urls, 'reference_image_urls')
    params.reference_video_urls = urlList(body.reference_video_urls, 'reference_video_urls')
    params.reference_audio_urls = urlList(body.reference_audio_urls, 'reference_audio_urls')
    if (body.image_url !== undefined) params.image_url = refUrl(body.image_url, 'image_url')
    if (body.first_frame_url !== undefined) params.first_frame_url = refUrl(body.first_frame_url, 'first_frame_url')
    if (body.last_frame_url !== undefined) params.last_frame_url = refUrl(body.last_frame_url, 'last_frame_url')
  }
  return {
    kind,
    clientToken,
    prompt: body.prompt.trim(),
    model,
    params,
    userData,
    notifyAddress,
    precheckToken: stringValue(body.precheck_token, 'precheck_token', 4096),
  }
}

export function businessRequestHash(request: NormalizedOpenRequest): string {
  const { clientToken: _clientToken, precheckToken: _precheckToken, ...body } = request
  return openApiRequestHash(body)
}
