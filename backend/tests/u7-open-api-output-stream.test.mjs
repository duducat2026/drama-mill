import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { openOutputContentResponse } from '../src/routes/open-output-content.js'

const directory = mkdtempSync(path.join(tmpdir(), 'u7-output-stream-'))
const absolute = path.join(directory, 'output.bin')
const bytes = Buffer.from(Array.from({ length: 256 }, (_, index) => index))
writeFileSync(absolute, bytes)
const app = new Hono()
app.get('/content', c => openOutputContentResponse(c, {
  absolute, size: bytes.length, mimeType: 'application/octet-stream',
}))
const server = serve({ fetch: app.fetch, port: 0 })
await once(server, 'listening')
const address = server.address()
assert(address && typeof address === 'object')
const base = `http://127.0.0.1:${address.port}/content`

after(async () => {
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
  rmSync(directory, { recursive: true, force: true })
})

test('鉴权产物代理在 Node 25 下并发读取完整流与多个 Range，不发生双关闭崩溃', async () => {
  const requests = [
    { range: null, status: 200, start: 0, end: 255 },
    { range: 'bytes=0-15', status: 206, start: 0, end: 15 },
    { range: 'bytes=16-63', status: 206, start: 16, end: 63 },
    { range: 'bytes=240-999', status: 206, start: 240, end: 255 },
    { range: 'bytes=-8', status: 206, start: 248, end: 255 },
  ]
  const responses = await Promise.all(requests.map(item => fetch(base, {
    headers: item.range ? { Range: item.range } : {},
  })))
  for (let index = 0; index < responses.length; index += 1) {
    const item = requests[index]
    const response = responses[index]
    assert.equal(response.status, item.status)
    assert.equal(response.headers.get('cache-control'), 'private, no-store')
    assert.equal(response.headers.get('accept-ranges'), 'bytes')
    const body = Buffer.from(await response.arrayBuffer())
    assert.deepEqual(body, bytes.subarray(item.start, item.end + 1))
    if (item.range) {
      assert.equal(response.headers.get('content-range'), `bytes ${item.start}-${item.end}/${bytes.length}`)
    }
  }
})

test('非法与不可满足 Range 返回 416 和零长度响应', async () => {
  for (const range of ['bytes=10-2', 'bytes=256-300', 'bytes=0-1,3-4']) {
    const response = await fetch(base, { headers: { Range: range } })
    assert.equal(response.status, 416)
    assert.equal(response.headers.get('content-range'), `bytes */${bytes.length}`)
    assert.equal((await response.arrayBuffer()).byteLength, 0)
  }
})

test('HEAD 请求回空头不泄漏 FileHandle，后续 GET 仍正常', async () => {
  // 回归：HEAD 无 body 流不被消费，预先 open 的句柄泄漏到 GC 后 Node 25 直接 ERR_INVALID_STATE 崩进程
  for (let index = 0; index < 20; index += 1) {
    const response = await fetch(base, { method: 'HEAD' })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-length'), String(bytes.length))
    assert.equal((await response.arrayBuffer()).byteLength, 0)
  }
  const ranged = await fetch(base, { method: 'HEAD', headers: { Range: 'bytes=0-15' } })
  assert.equal(ranged.status, 206)
  assert.equal(ranged.headers.get('content-range'), `bytes 0-15/${bytes.length}`)
  const followUp = await fetch(base)
  assert.equal(followUp.status, 200)
  assert.deepEqual(Buffer.from(await followUp.arrayBuffer()), bytes)
})
