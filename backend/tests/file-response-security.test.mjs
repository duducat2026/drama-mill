import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hono } from 'hono'
import { applyFileResponseSecurity, isInlineMediaType } from '../src/utils/file-response-security.ts'
import { openOutputContentResponse } from '../src/routes/open-output-content.ts'

test('安全图片、视频和音频保持内联类型并统一 nosniff', () => {
  for (const type of ['image/png', 'image/jpeg', 'video/mp4', 'audio/mpeg']) {
    const headers = new Map()
    const context = { header: (name, value) => headers.set(name.toLowerCase(), value) }
    assert.equal(applyFileResponseSecurity(context, type), type)
    assert.equal(headers.get('content-type'), undefined)
    assert.equal(headers.get('x-content-type-options'), 'nosniff')
    assert.equal(headers.get('content-disposition'), undefined)
  }
})

test('HTML、文本、文档和未知类型强制二进制附件', () => {
  for (const type of ['text/html', 'text/plain; charset=utf-8', 'application/pdf', 'application/octet-stream']) {
    assert.equal(isInlineMediaType(type), false)
    const headers = new Map()
    const context = { header: (name, value) => headers.set(name.toLowerCase(), value) }
    assert.equal(applyFileResponseSecurity(context, type), 'application/octet-stream')
    assert.equal(headers.get('content-type'), 'application/octet-stream')
    assert.equal(headers.get('content-disposition'), 'attachment')
    assert.equal(headers.get('x-content-type-options'), 'nosniff')
  }
})

test('签名文件响应保留 Range/206 与私有缓存语义', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drama-mill-range-'))
  const absolute = path.join(root, 'sample.mp4')
  fs.writeFileSync(absolute, 'abcdef')
  try {
    const app = new Hono()
    app.get('/file', c => openOutputContentResponse(c, {
      absolute, size: 6, mimeType: 'video/mp4',
    }, 'private, max-age=60'))
    const response = await app.request('/file', { headers: { Range: 'bytes=1-3' } })
    assert.equal(response.status, 206)
    assert.equal(response.headers.get('content-range'), 'bytes 1-3/6')
    assert.equal(response.headers.get('content-length'), '3')
    assert.equal(response.headers.get('cache-control'), 'private, max-age=60')
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(await response.text(), 'bcd')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
