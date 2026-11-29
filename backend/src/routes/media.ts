/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** 私有媒体内容入口：不依赖 JWT 中间件，凭短时签名读取并实时复核授权。 */
import { Hono } from 'hono'
import { readSignedMedia, MediaAccessError } from '../services/media-access.js'
import { auditMediaDenial } from '../services/media-response.js'
import { openOutputContentResponse } from './open-output-content.js'

const app = new Hono()

app.get('/:id/content', async (c) => {
  const id = Number(c.req.param('id'))
  const token = c.req.query('token') || ''
  const variant = c.req.query('variant') || 'original'
  try {
    const file = await readSignedMedia(id, token, variant)
    return await openOutputContentResponse(c, file, 'private, max-age=60')
  } catch (err) {
    const error = err instanceof MediaAccessError ? err : new MediaAccessError(404, '媒体不存在')
    await auditMediaDenial(c, id, error.message)
    return c.json({ code: error.status, message: error.message }, error.status as any)
  }
})

export default app
