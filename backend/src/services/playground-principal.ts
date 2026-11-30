/*
 * Drama Mill — AI 短剧生成平台
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */
import type { Context } from 'hono'
import { randomUUID } from 'node:crypto'
import { OPEN_API_SCOPES, type OpenApiPrincipal } from './open-api-types.js'

export function canvasPrincipal(c: Context): OpenApiPrincipal {
  const user = c.get('user')
  const workspace = c.get('workspace')
  return {
    userId: user.id,
    username: user.username,
    workspaceId: workspace.id,
    workspaceType: workspace.type,
    apiKeyId: null,
    scopes: [...OPEN_API_SCOPES],
    requestId: randomUUID(),
    source: 'playground',
  }
}
