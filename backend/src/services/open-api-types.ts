/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** U7 开放 API 共享类型。 */
export const OPEN_API_SCOPES = ['jobs:precheck', 'jobs:submit', 'jobs:read', 'outputs:read'] as const
export type OpenApiScope = typeof OPEN_API_SCOPES[number]
export type OpenJobKind = 'image' | 'video'

export interface OpenApiPrincipal {
  userId: number
  username: string
  workspaceId: number | null
  workspaceType: 'personal' | 'team' | null
  apiKeyId: number | null
  scopes: OpenApiScope[]
  requestId: string
  source: 'open' | 'playground'
}

export interface NormalizedOpenRequest {
  kind: OpenJobKind
  clientToken?: string
  prompt: string
  model?: string
  params: Record<string, unknown>
  userData?: unknown
  notifyAddress?: string
  precheckToken?: string
}

export function parseOpenApiScopes(raw: string): OpenApiScope[] {
  try {
    const value = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return value.filter((item): item is OpenApiScope => OPEN_API_SCOPES.includes(item))
  } catch {
    return []
  }
}

export function hasOpenApiScope(principal: OpenApiPrincipal, scope: OpenApiScope): boolean {
  return principal.source === 'playground' || principal.scopes.includes(scope)
}
