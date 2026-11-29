import { api, ApiError, authHeaders, BASE, redirectToLogin } from './core'

export const OPEN_API_SCOPES = ['jobs:precheck', 'jobs:submit', 'jobs:read', 'outputs:read'] as const
export type OpenApiScope = typeof OPEN_API_SCOPES[number]
export type OpenJobKind = 'image' | 'video'
export type OpenJobStatus = 'queued' | 'running' | 'succeeded' | 'failed'

export interface OpenJobRequest {
  prompt: string
  model?: string
  client_token?: string
  precheck_token?: string
  user_data?: unknown
  notify_address?: string
  size?: string
  reference_images?: string[]
  duration?: number
  aspect_ratio?: '16:9' | '9:16' | '1:1' | '4:3' | '3:4'
  resolution?: '480p' | '720p' | '1080p' | '2K'
  generate_audio?: boolean
  image_url?: string
  first_frame_url?: string
  last_frame_url?: string
  reference_image_urls?: string[]
  reference_video_urls?: string[]
  reference_audio_urls?: string[]
}

export interface OpenJobUsage {
  amount: number
  currency: 'CNY'
  price_missing: boolean
}

export interface OpenJobOutput {
  output_id: string
  kind: OpenJobKind
  mime_type: string
  size_bytes: number
  sha256: string
  content_url: string
  created_at: string
}

export interface OpenJob {
  job_id: string
  status: OpenJobStatus
  kind: OpenJobKind
  client_token: string
  user_data: unknown
  provider: string | null
  model: string | null
  error: { code: string; message: string } | null
  outputs: OpenJobOutput[]
  usage: OpenJobUsage | null
  created_at: string
  updated_at: string
  completed_at: string | null
}

export interface OpenPrecheck {
  valid: true
  request_hash: string
  precheck_token: string
  expires_at: string
  resolved: { provider: string; model: string }
  estimate: { amount: number | null; currency: 'CNY'; price_missing: boolean }
  warnings: string[]
}

export interface OpenApiStatus {
  enabled: boolean
  scopes: OpenApiScope[]
  openapi_url: string
}

export interface OpenApiKey {
  id: number
  name: string
  key_prefix: string
  scopes: OpenApiScope[]
  rate_limit_per_minute: number
  max_active_jobs: number
  expires_at: string | null
  revoked_at: string | null
  last_used_at: string | null
  created_at: string
  status: 'active' | 'expired' | 'revoked'
}

export interface CreateApiKeyInput {
  name: string
  scopes: OpenApiScope[]
  expires_at?: string
  rate_limit_per_minute: number
  max_active_jobs: number
}

export interface OpenApiCredentials {
  id: number
  api_key: string
  callback_secret: string
  warning: string
}

export interface CallbackEvent {
  event_id: string
  event_type: string
  job_id: string
  status: string
  attempt_count: number
  last_error: string | null
  created_at: string
  delivered_at: string | null
}

export const openApiAPI = {
  status: () => api.get<OpenApiStatus>('/open-api/status'),
  keys: () => api.get<OpenApiKey[]>('/open-api/keys'),
  createKey: (input: CreateApiKeyInput) => api.post<OpenApiCredentials>('/open-api/keys', input),
  revokeKey: (id: number) => api.post<{ revoked: boolean }>(`/open-api/keys/${id}/revoke`),
  callbackEvents: (status = 'dead') => api.get<CallbackEvent[]>(`/open-api/callback-events?status=${encodeURIComponent(status)}`),
  replayCallback: (eventId: string) => api.post<{ replayed: boolean }>(`/open-api/callback-events/${encodeURIComponent(eventId)}/replay`),
}

/** 产物内容不是公开静态资源：必须携带当前用户 JWT，并以 Blob 供 img/video 使用。 */
export async function fetchPlaygroundOutput(contentUrl: string): Promise<Blob> {
  if (!/^\/api\/v1\/playground\/jobs\/[A-Za-z0-9_-]+\/outputs\/[A-Za-z0-9_-]+\/content$/.test(contentUrl)) {
    throw new ApiError('产物地址无效', 400, 'INVALID_OUTPUT_URL')
  }
  const response = await fetch(`${BASE}${contentUrl}`, { headers: authHeaders() })
  if (!response.ok) {
    if (response.status === 401) redirectToLogin(contentUrl)
    let message = `产物读取失败 (${response.status})`
    try {
      const body = await response.json()
      message = body?.error?.message || body?.message || message
    } catch { /* 网关错误页没有 JSON */ }
    throw new ApiError(message, response.status)
  }
  return response.blob()
}
