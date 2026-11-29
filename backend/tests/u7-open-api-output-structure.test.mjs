import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

const outputs = read('src/services/open-api-outputs.ts')
const content = read('src/routes/open-output-content.ts')
const range = read('src/utils/open-api-range.ts')
const dto = read('src/services/open-api-dto.ts')

test('产物登记限制在租户图片/视频目录，拒绝绝对路径、穿越与非法扩展名', () => {
  assert.match(outputs, /image: new Set\(\['\.png', '\.jpg', '\.jpeg', '\.webp', '\.gif'\]\)/)
  assert.match(outputs, /video: new Set\(\['\.mp4', '\.mov', '\.webm', '\.m4v'\]\)/)
  assert.match(outputs, /path\.isAbsolute\(localPath\)/)
  assert.match(outputs, /!localPath\.startsWith\(prefix\)/)
  assert.match(outputs, /localPath\.split\('\/'\)\.includes\('\.\.'\)/)
  assert.match(outputs, /ALLOWED_EXT\[kind\]\?\.has\(extension\)/)
})

test('realpath 双重 containment 防止符号链接逃逸，空文件不可登记', () => {
  assert.match(outputs, /realpath\(categoryDir\(category\)\)/)
  assert.match(outputs, /realpath\(getAbsolutePath\(localPath\)\)/)
  assert.match(outputs, /!isWithin\(root, absolute\) \|\| !isWithin\(path\.join\(root, String\(userId\)\), absolute\)/)
  assert.match(outputs, /!info\.isFile\(\) \|\| info\.size <= 0/)
  assert.match(outputs, /relative === '' \|\| \(!relative\.startsWith\('\.\.'\) && !path\.isAbsolute\(relative\)\)/)
})

test('产物登记计算 SHA-256 并在作业行锁内去重', () => {
  assert.match(outputs, /createHash\('sha256'\)/)
  assert.match(outputs, /createReadStream\(absolute\)/)
  assert.match(outputs, /from\(schema\.openJobs\)[\s\S]*?for\('update'\)/)
  assert.match(outputs, /if \(existing\) return existing/)
  assert.match(outputs, /outputId = randomUUID\(\)/)
  assert.match(outputs, /userId: job\.userId/)
  assert.match(outputs, /localPath,/)
})

test('读取产物同时校验作业与 output 所有权，且再次执行文件安全校验', () => {
  assert.match(outputs, /eq\(schema\.openJobs\.jobId, jobId\)/)
  assert.match(outputs, /eq\(schema\.openJobs\.userId, principal\.userId\)/)
  assert.match(outputs, /eq\(schema\.openJobs\.source, principal\.source\)/)
  assert.match(outputs, /principal\.apiKeyId == null[\s\S]*?isNull\(schema\.openJobs\.apiKeyId\)/)
  assert.match(outputs, /eq\(schema\.openOutputs\.outputId, outputId\)/)
  assert.match(outputs, /safeOutputPath\(row\.output\.localPath, row\.output\.kind, row\.output\.userId\)/)
  assert.match(outputs, /OUTPUT_NOT_FOUND/)
})

test('鉴权内容代理禁止公开缓存并支持单范围 Range', () => {
  assert.match(content, /applyFileResponseSecurity\(c, file\.mimeType\)/)
  assert.match(content, /c\.header\('Content-Type', contentType\)/)
  assert.match(content, /cacheControl = 'private, no-store'/)
  assert.match(content, /c\.header\('Cache-Control', cacheControl\)/)
  assert.match(content, /c\.header\('Accept-Ranges', 'bytes'\)/)
  assert.match(content, /parseByteRange\(c\.req\.header\('Range'\), file\.size\)/)
  assert.match(content, /return c\.body\(null, 416\)/)
  assert.match(content, /bytes \$\{range\.start\}-\$\{range\.end\}\/\$\{file\.size\}/)
  assert.match(content, /new ReadableStream<Uint8Array>/)
  assert.match(content, /handle\.read\(buffer, 0, length, position\)/)
  assert.match(content, /async cancel\(\)/)
  assert.match(content, /return c\.body\(body, range \? 206 : 200\)/)
  assert.doesNotMatch(content, /createReadStream/)
  assert.doesNotMatch(content, /Cache-Control', 'public/)
})

test('Range 解析拒绝多段、逆序和超界请求', () => {
  assert.match(range, /\^bytes=\(\\d\*\)-\(\\d\*\)\$/)
  assert.match(range, /!match\[1\] && !match\[2\]/)
  assert.match(range, /Number\.isSafeInteger/)
  assert.match(range, /start > end \|\| start >= size/)
  assert.match(range, /suffix <= 0/)
  assert.match(range, /end = Math\.min\(end, size - 1\)/)
})

test('DTO 不暴露本地路径，Playground 与公开 API 使用各自鉴权内容地址', () => {
  const outputDto = dto.slice(dto.indexOf('export function openOutputDto'), dto.indexOf('export function openJobDto'))
  assert.doesNotMatch(outputDto, /localPath|absolute|userId/)
  assert.match(outputDto, /source === 'playground'/)
  assert.match(outputDto, /\/api\/v1\/playground\/jobs\//)
  assert.match(outputDto, /\/open\/v1\/jobs\//)
})
