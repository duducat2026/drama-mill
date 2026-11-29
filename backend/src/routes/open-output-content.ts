/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { open } from 'fs/promises'
import type { Context } from 'hono'
import { parseByteRange } from '../utils/open-api-range.js'
import { applyFileResponseSecurity } from '../utils/file-response-security.js'

const CHUNK_SIZE = 64 * 1024

async function fileByteStream(absolute: string, start: number, end: number) {
  const handle = await open(absolute, 'r')
  let position = start
  let closed = false
  const close = async () => {
    if (closed) return
    closed = true
    await handle.close()
  }
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (closed) return
      try {
        if (position > end) {
          await close()
          controller.close()
          return
        }
        const length = Math.min(CHUNK_SIZE, end - position + 1)
        const buffer = Buffer.alloc(length)
        const { bytesRead } = await handle.read(buffer, 0, length, position)
        if (!bytesRead) {
          await close()
          controller.close()
          return
        }
        position += bytesRead
        controller.enqueue(buffer.subarray(0, bytesRead))
        if (position > end) {
          await close()
          controller.close()
        }
      } catch (err) {
        if (!closed) controller.error(err)
        await close()
      }
    },
    async cancel() {
      await close()
    },
  })
}

export async function openOutputContentResponse(
  c: Context,
  file: { absolute: string; size: number; mimeType: string },
  cacheControl = 'private, no-store',
) {
  const contentType = applyFileResponseSecurity(c, file.mimeType)
  c.header('Content-Type', contentType)
  c.header('Cache-Control', cacheControl)
  c.header('Accept-Ranges', 'bytes')
  c.header('Content-Length', String(file.size))
  const range = parseByteRange(c.req.header('Range'), file.size)
  if (range === 'invalid' || range === 'unsatisfiable') {
    c.header('Content-Range', `bytes */${file.size}`)
    c.header('Content-Length', '0')
    return c.body(null, 416)
  }
  if (range) {
    c.header('Content-Range', `bytes ${range.start}-${range.end}/${file.size}`)
    c.header('Content-Length', String(range.end - range.start + 1))
  }
  const start = range?.start ?? 0
  const end = range?.end ?? file.size - 1
  const body = await fileByteStream(file.absolute, start, end)
  return c.body(body, range ? 206 : 200)
}
