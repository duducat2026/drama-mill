/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { randomUUID } from 'crypto'
import { Hono } from 'hono'
import { createApiKey, listApiKeys, revokeApiKey, type CreateApiKeyInput } from '../services/open-api-keys.js'
import { listCallbackEvents, replayCallbackEvent } from '../services/open-api-callbacks.js'
import { isOpenApiEnabled } from '../services/open-api-config.js'
import { invalidRequest, openApiErrorResponse } from '../services/open-api-errors.js'
import { OPEN_API_SCOPES } from '../services/open-api-types.js'
import { readOpenApiJson } from './open-api-body.js'

const openApiKeys = new Hono()
openApiKeys.onError((err, c) => openApiErrorResponse(c, err, randomUUID()))

openApiKeys.get('/status', c => c.json({
  enabled: isOpenApiEnabled(), scopes: OPEN_API_SCOPES, openapi_url: '/open/v1/openapi.json',
}))

openApiKeys.get('/keys', async c => {
  const workspace = c.get('workspace')
  return c.json(await listApiKeys(c.get('user').id, workspace.id, workspace.type))
})

openApiKeys.post('/keys', async c => {
  const body = await readOpenApiJson(c)
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalidRequest('请求体必须为 JSON 对象')
  const created = await createApiKey(c.get('user').id, body as CreateApiKeyInput, c.get('workspace').id)
  return c.json({
    id: created.id,
    api_key: created.fullKey,
    callback_secret: created.callbackSecret,
    warning: '明文 API Key 与回调签名密钥仅展示一次，请立即安全保存。',
  }, 201)
})

openApiKeys.post('/keys/:id/revoke', async c => {
  const id = Number(c.req.param('id'))
  if (!Number.isInteger(id) || id <= 0) invalidRequest('Key id 无效')
  const workspace = c.get('workspace')
  const revoked = await revokeApiKey(c.get('user').id, id, workspace.id, workspace.type)
  if (!revoked) return c.json({ message: 'Key 不存在' }, 404)
  return c.json({ revoked: true })
})

openApiKeys.get('/callback-events', async c => {
  const workspace = c.get('workspace')
  return c.json(await listCallbackEvents(
    c.get('user').id, c.req.query('status') || 'dead', workspace.id, workspace.type,
  ))
})

openApiKeys.post('/callback-events/:event_id/replay', async c => {
  const workspace = c.get('workspace')
  const replayed = await replayCallbackEvent(c.get('user').id, c.req.param('event_id'), workspace.id, workspace.type)
  if (!replayed) return c.json({ message: '回调事件不存在' }, 404)
  return c.json({ replayed: true })
})

export default openApiKeys
