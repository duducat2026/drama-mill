import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

test('U8 媒体登记校验真实路径、内容摘要、工作室归属与幂等恢复', () => {
  const paths = read('src/utils/media-paths.ts')
  assert.match(paths, /const PRIVATE_CATEGORIES = new Set\(\[/)
  const src = read('src/services/media-registry.ts')
  assert.match(src, /await realpath\(categoryDir\(category\)\)/)
  assert.match(src, /await realpath\(getAbsolutePath\(rel\)\)/)
  assert.match(src, /createHash\('sha256'\)/)
  assert.match(src, /resolveWorkspaceAttribution\(input\)/)
  assert.match(src, /existing\.workspaceId !== attribution\.workspaceId/)
  assert.match(src, /onDuplicateKeyUpdate\(\{ set: \{ deletedAt: null \} \}\)/)
  assert.match(src, /export async function markMediaDeleted/)
  const schema = read('src/db/schema-workspaces.ts')
  assert.match(schema, /uniqueIndex\('uk_media_objects_path'\)/)
  assert.match(schema, /index\('idx_media_objects_workspace'\)/)
  assert.match(schema, /index\('idx_media_objects_project'\)/)
})

test('U8 媒体读取实时复核用户、成员版本、项目授权与文件完整性', () => {
  const src = read('src/services/media-access.ts')
  assert.match(src, /user\.status !== 'active'/)
  assert.match(src, /eq\(schema\.workspaceMemberships\.status, 'active'\)/)
  assert.match(src, /row\.version !== claims\.mv/)
  assert.match(src, /getProjectForActor\(actor, media\.dramaId, 'view'\)/)
  assert.match(src, /project\.accessVersion \|\| 0\) !== claims\.pv/)
  assert.match(src, /episode\.dramaId !== media\.dramaId/)
  assert.match(src, /variant !== 'thumb' && variant !== 'poster'/)
  assert.match(src, /eq\(schema\.mediaObjects\.workspaceId, media\.workspaceId\)/)
  assert.match(src, /derived\.dramaId !== media\.dramaId/)
  assert.match(src, /file\.size !== target\.sizeBytes/)
})

test('U8 媒体路由位于 JWT 业务入口之前并复用 Range 内容响应', () => {
  const index = read('src/index.ts')
  const mediaRoute = index.indexOf("app.route('/api/v1/media', media)")
  const apiRoute = index.indexOf("app.route('/api/v1', api)")
  assert.ok(mediaRoute >= 0 && mediaRoute < apiRoute)
  assert.match(index, /api\.use\('\*', mediaResponseMiddleware\)/)
  assert.match(index, /workspacesEnabled\(\) && !isOfficialStaticPath\(c\.req\.path\)/)
  assert.match(index, /openOutputContentResponse\(\s*c,\s*\{ absolute: abs, size, mimeType: resolved\.contentType \},\s*'public, max-age=31536000, immutable',?\s*\)/)
  assert.doesNotMatch(index, /fs\.createReadStream/)
  const route = read('src/routes/media.ts')
  assert.match(route, /readSignedMedia\(id, token, variant\)/)
  assert.match(route, /openOutputContentResponse\(c, file, 'private, max-age=60'\)/)
  assert.match(route, /auditMediaDenial\(c, id, error\.message\)/)
})

test('U8 媒体响应保留业务裸路径、签发独立映射且不消费原响应体', () => {
  const src = read('src/services/media-response.ts')
  assert.match(src, /await original\.clone\(\)\.text\(\)/)
  assert.match(src, /eq\(schema\.mediaObjects\.workspaceId, actor\.workspace\.id\)/)
  assert.match(src, /accessibleDramaIds\(actor, 'view'\)/)
  assert.match(src, /signMediaToken\(\{/)
  assert.match(src, /media_urls: Object\.fromEntries\(urls\)/)
  assert.match(src, /if \(!rel \|\| !value\.startsWith\('\/'\)\) return value/)
  assert.match(src, /return urls\.get\(rel\) \|\| ''/)
  assert.match(src, /collectPaths\(json\?\.data, paths\)/)
  assert.doesNotMatch(src, /detail: JSON\.stringify\(\{ media_id: mediaId, reason, token/)
})

test('U8 生成、上传、Agent、FFmpeg、编辑与配音产物全部登记', () => {
  const checks = [
    ['src/services/generation-poll.ts', 'registerTaskOutputs(record, [localPath, thumbPath])'],
    ['src/services/generation-poll.ts', 'registerTaskOutputs(record, [localPath, posterPath])'],
    ['src/routes/upload.ts', 'registerUploads(c, [path, thumbPath])'],
    ['src/routes/upload.ts', 'registerUploads(c, [path])'],
    ['src/routes/agent-chat.ts', "registerMediaFile(relPath, { userId: c.get('user').id, workspaceId: c.get('workspace')?.id })"],
    ['src/services/ffmpeg-merge.ts', 'registerMediaFiles([mergedRelative, posterPath]'],
    ['src/services/edit-render.ts', 'registerMediaFiles([mergedUrl, posterPath]'],
    ['src/services/audio-mix.ts', 'registerMediaFile(rel, { userId, dramaId, episodeId })'],
    ['src/services/tts-line.ts', 'registerMediaFile(audioPath, { userId, workspaceId, dramaId, episodeId }, options)'],
    ['src/services/voice-service.ts', 'registerMediaFile(samplePath, { userId: user.id, workspaceId: user.workspaceId })'],
    ['src/services/subtitle-service.ts', 'registerMediaFile(relativePath, {'],
    ['src/services/translate-srt.ts', 'registerMediaFile(relativePath, {'],
  ]
  for (const [file, expected] of checks) assert.ok(read(file).includes(expected), `${file}: ${expected}`)
})

test('U8 删除、重配与翻译失效同步撤销媒体登记', () => {
  const checks = [
    ['src/routes/merge.ts', 'await markMediaDeleted(rel)'],
    ['src/services/voice-service.ts', 'await markMediaDeleted(row.samplePath)'],
    ['src/services/subtitle-service.ts', 'await markMediaDeleted(r.audioPath)'],
    ['src/services/tts-generation.ts', 'for (const row of previous) await markMediaDeleted(row.audioPath)'],
    ['src/services/translate-source.ts', 'for (const row of oldAudio) await markMediaDeleted(row.audioPath)'],
    ['src/services/translate-source.ts', 'await markMediaDeleted(oldAudio?.audioPath)'],
  ]
  for (const [file, expected] of checks) assert.ok(read(file).includes(expected), `${file}: ${expected}`)
})

test('U8 翻译纯函数不在模块加载时初始化数据库或媒体登记', () => {
  const src = read('src/services/translate-source.ts')
  assert.doesNotMatch(src, /from '\.\/media-registry\.js'/)
  assert.doesNotMatch(src, /from '\.\.\/db\/index\.js'/)
  assert.equal((src.match(/await import\('\.\/media-registry\.js'\)/g) || []).length, 3)
})

test('U8 审计与媒体入口不落签名 token', () => {
  const audit = read('src/middleware/audit.ts')
  assert.match(audit, /\[signed-media-url\]/)
  const response = read('src/services/media-response.ts')
  assert.match(response, /detail: JSON\.stringify\(\{ media_id: mediaId, reason \}\)/)
  assert.doesNotMatch(response, /token: c\.req\.query/)
})
