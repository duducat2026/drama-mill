import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { clearMediaUrls, mediaUrl, rememberMediaUrls } from '../app/utils/media-url.ts'
import { posterOf, thumbOf } from '../app/composables/useMedia.ts'

const core = readFileSync(new URL('../app/api/core.ts', import.meta.url), 'utf8')
const signed = '/api/v1/media/7/content?token=abc.def'

test('U8 API 普通请求与上传响应都会记住签名媒体映射', () => {
  assert.match(core, /import \{ rememberMediaUrls \} from '~\/utils\/media-url'/)
  assert.equal((core.match(/rememberMediaUrls\(json\?\.media_urls\)/g) || []).length, 2)
})

test('U8 前端裸路径与绝对静态路径都解析为签名地址', () => {
  clearMediaUrls()
  rememberMediaUrls({ 'static/images/11/17/a.png': signed })
  assert.equal(mediaUrl('static/images/11/17/a.png'), signed)
  assert.equal(mediaUrl('/static/images/11/17/a.png'), signed)
  assert.equal(mediaUrl('static/images/missing.png'), '/static/images/missing.png')
  assert.equal(mediaUrl('https://example.test/a.png'), 'https://example.test/a.png')
  assert.equal(mediaUrl(''), '')
  rememberMediaUrls({ 'static/images/11/17/a.png': '/api/v1/media/8/content?token=new.token' })
  assert.equal(mediaUrl('static/images/11/17/a.png'), '/api/v1/media/8/content?token=new.token')
  clearMediaUrls()
  assert.equal(mediaUrl('static/images/11/17/a.png'), '/static/images/11/17/a.png')
})

test('U8 签名媒体缩略图与海报通过变体参数读取登记派生文件', () => {
  assert.equal(thumbOf(signed), `${signed}&variant=thumb`)
  assert.equal(posterOf(signed), `${signed}&variant=poster`)
  assert.equal(thumbOf('/static/images/11/17/a.png'), '/static/images/11/17/a_thumb.webp')
  assert.equal(posterOf('/static/videos/11/17/a.mp4'), '/static/videos/11/17/a_poster.jpg')
  assert.equal(posterOf('https://example.test/a.mp4'), '')
})
