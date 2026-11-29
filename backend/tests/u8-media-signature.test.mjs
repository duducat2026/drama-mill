import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Hono } from 'hono'
import {
  MEDIA_SIGNATURE_TTL_SECONDS,
  mediaContentPath,
  signMediaToken,
  verifyMediaToken,
} from '../src/utils/media-signature.ts'
import { normalizePrivateMediaPath, privateStaticPath } from '../src/utils/media-paths.ts'
import { isOfficialStaticPath } from '../src/utils/storage-core.ts'
import { openOutputContentResponse } from '../src/routes/open-output-content.ts'

const originalSecret = process.env.MEDIA_SIGNING_SECRET
const originalJwtSecret = process.env.JWT_SECRET
process.env.MEDIA_SIGNING_SECRET = 'u8-media-test-secret'
after(() => {
  if (originalSecret === undefined) delete process.env.MEDIA_SIGNING_SECRET
  else process.env.MEDIA_SIGNING_SECRET = originalSecret
  if (originalJwtSecret === undefined) delete process.env.JWT_SECRET
  else process.env.JWT_SECRET = originalJwtSecret
})

const claims = { mid: 7, uid: 11, wid: 13, pid: 17, mv: 3, pv: 5 }

test('U8 媒体签名绑定媒体、用户、工作室、项目与权限版本', () => {
  const token = signMediaToken(claims)
  const verified = verifyMediaToken(token)
  assert.equal(MEDIA_SIGNATURE_TTL_SECONDS, 300)
  assert.deepEqual({ ...verified, exp: 0 }, { ...claims, exp: 0 })
  assert.ok(verified.exp > Math.floor(Date.now() / 1000))
  const contentPath = mediaContentPath(claims.mid, token)
  assert.match(contentPath, /^\/api\/v1\/media\/7\/content\?token=/)
  const url = new URL(contentPath, 'http://localhost')
  assert.equal(url.searchParams.get('token'), token)
})

test('U8 媒体签名拒绝篡改、过期、非法编码与额外段', () => {
  const token = signMediaToken(claims)
  const [payload, signature] = token.split('.')
  const changed = Buffer.from(JSON.stringify({ ...claims, uid: 99, exp: Math.floor(Date.now() / 1000) + 60 }))
    .toString('base64url')
  const flipped = `${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`
  assert.equal(verifyMediaToken(`${changed}.${signature}`), null)
  assert.equal(verifyMediaToken(`${payload}.${flipped}`), null)
  assert.equal(verifyMediaToken(`${payload}.${signature}.extra`), null)
  assert.equal(verifyMediaToken(`${payload}.***`), null)
  assert.equal(verifyMediaToken(signMediaToken(claims, -1)), null)
  assert.equal(verifyMediaToken(''), null)
})

test('U8 媒体签名拒绝非法声明且缺少媒体密钥时不回退 JWT', () => {
  assert.throws(() => signMediaToken({ ...claims, mid: 0 }), /媒体签名参数无效/)
  assert.throws(() => signMediaToken({ ...claims, wid: 0 }), /媒体签名参数无效/)
  delete process.env.MEDIA_SIGNING_SECRET
  delete process.env.JWT_SECRET
  assert.throws(() => signMediaToken(claims), /MEDIA_SIGNING_SECRET 未配置/)
  process.env.JWT_SECRET = 'u8-jwt-fallback-secret'
  assert.throws(() => signMediaToken(claims), /MEDIA_SIGNING_SECRET 未配置/)
  delete process.env.JWT_SECRET
  process.env.MEDIA_SIGNING_SECRET = 'u8-media-test-secret'
})

test('U8 私有媒体路径只接受六类受控相对路径', () => {
  for (const category of ['images', 'videos', 'merged', 'uploads', 'audio', 'temp']) {
    const value = `static/${category}/11/17/file.bin`
    assert.equal(normalizePrivateMediaPath(`/${value}`), value)
    assert.equal(privateStaticPath(`${value}?download=1`), value)
  }
  for (const value of [
    'static/official/logo.png',
    'static/images/../secret.png',
    'static/images//11/file.png',
    'static/images/11\\file.png',
    '/etc/passwd',
    'https://example.test/static/images/11/file.png',
  ]) {
    assert.equal(privateStaticPath(value), null, value)
  }
})

test('U8 工作室静态公开入口只允许 official 安全路径', () => {
  for (const value of [
    '/static/official/logo.png',
    '/static/official/fonts/noto.ttf',
  ]) assert.equal(isOfficialStaticPath(value), true, value)
  for (const value of [
    '/static/images/11/17/file.png',
    '/static/official/../secret.png',
    '/static/official//logo.png',
    '/static/official\\logo.png',
    '/official/logo.png',
  ]) assert.equal(isOfficialStaticPath(value), false, value)
})

test('U8 签名媒体内容响应支持 Range/206、MIME 与私有缓存', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'drama-mill-u8-media-'))
  const absolute = path.join(dir, 'sample.txt')
  await writeFile(absolute, '0123456789')
  const app = new Hono()
  app.get('/content', c => openOutputContentResponse(
    c,
    { absolute, size: 10, mimeType: 'text/plain; charset=utf-8' },
    'private, max-age=60',
  ))
  try {
    const full = await app.request('http://localhost/content')
    assert.equal(full.status, 200)
    assert.equal(full.headers.get('cache-control'), 'private, max-age=60')
    assert.equal(full.headers.get('accept-ranges'), 'bytes')
    assert.equal(full.headers.get('content-length'), '10')
    assert.equal(await full.text(), '0123456789')

    const partial = await app.request('http://localhost/content', { headers: { Range: 'bytes=2-5' } })
    assert.equal(partial.status, 206)
    assert.equal(partial.headers.get('content-range'), 'bytes 2-5/10')
    assert.equal(partial.headers.get('content-length'), '4')
    assert.equal(await partial.text(), '2345')

    const invalid = await app.request('http://localhost/content', { headers: { Range: 'bytes=10-11' } })
    assert.equal(invalid.status, 416)
    assert.equal(invalid.headers.get('content-range'), 'bytes */10')
    assert.equal(invalid.headers.get('content-length'), '0')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
