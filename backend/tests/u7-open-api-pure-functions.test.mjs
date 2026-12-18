import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const { normalizeOpenApiRequest, businessRequestHash } = await import('../src/services/open-api-validation.js')
const { OPEN_API_SCOPES, parseOpenApiScopes, hasOpenApiScope } = await import('../src/services/open-api-types.js')
const { OpenApiError } = await import('../src/services/open-api-errors.js')
const { isOpenApiEnabled, assertOpenApiEnabled } = await import('../src/services/open-api-config.js')
const { openOutputGraceMs, outputWaitExpired } = await import('../src/services/open-api-output-policy.js')
const { openJobDto, openOutputDto, publicJobStatus } = await import('../src/services/open-api-dto.js')
const { parseByteRange } = await import('../src/utils/open-api-range.js')
const { validateCallbackUrl, isPublicAddress, pinnedLookup } = await import('../src/utils/open-api-callback-url.js')
const { isPromptKey, promptMetadata } = await import('../src/utils/prompt-metadata.js')
const { sanitizeValue } = await import('../src/utils/task-logger.js')
const {
  newOpenApiKey, hashOpenApiKey, openApiRequestHash, signPrecheckToken, verifyPrecheckToken,
  signCallbackBody, safeHexEqual, encryptCallbackSecret, decryptCallbackSecret,
} = await import('../src/utils/open-api-signature.js')

const originalEnv = {
  hash: process.env.OPEN_API_HASH_SECRET,
  callback: process.env.OPEN_CALLBACK_SECRET_KEY,
  enabled: process.env.OPEN_API_ENABLED,
  hosts: process.env.OPEN_CALLBACK_ALLOWED_HOSTS,
  grace: process.env.OPEN_OUTPUT_GRACE_MS,
}
process.env.OPEN_API_HASH_SECRET = 'u7-test-hash-secret'
process.env.OPEN_CALLBACK_SECRET_KEY = 'u7-test-callback-secret'
after(() => {
  for (const [name, value] of Object.entries({
    OPEN_API_HASH_SECRET: originalEnv.hash,
    OPEN_CALLBACK_SECRET_KEY: originalEnv.callback,
    OPEN_API_ENABLED: originalEnv.enabled,
    OPEN_CALLBACK_ALLOWED_HOSTS: originalEnv.hosts,
    OPEN_OUTPUT_GRACE_MS: originalEnv.grace,
  })) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
})

function invalid(run) {
  assert.throws(run, err => err instanceof OpenApiError && err.code === 'INVALID_REQUEST')
}

test('scope 解析过滤未知值，Playground 拥有内部完整权限', () => {
  assert.deepEqual([...OPEN_API_SCOPES], ['jobs:precheck', 'jobs:submit', 'jobs:read', 'outputs:read'])
  assert.deepEqual(parseOpenApiScopes('["jobs:read","evil","jobs:read"]'), ['jobs:read', 'jobs:read'])
  assert.deepEqual(parseOpenApiScopes('{bad'), [])
  const principal = { userId: 1, apiKeyId: null, source: 'playground', scopes: [] }
  assert.equal(hasOpenApiScope(principal, 'jobs:submit'), true)
  assert.equal(hasOpenApiScope({ ...principal, source: 'open' }, 'jobs:submit'), false)
})

test('请求规范化填充默认值并拒绝未知字段、非法 token 与 HTTP 素材', () => {
  const request = normalizeOpenApiRequest('image', {
    prompt: '  海边日落  ', client_token: 'token-0001', reference_images: ['https://cdn.example/a.png'],
  })
  assert.equal(request.prompt, '海边日落')
  assert.deepEqual(request.params, { size: '1920x1080', reference_images: ['https://cdn.example/a.png'] })
  invalid(() => normalizeOpenApiRequest('image', { prompt: 'x', client_token: 'token-0001', extra: true }))
  invalid(() => normalizeOpenApiRequest('image', { prompt: 'x', client_token: 'short' }))
  invalid(() => normalizeOpenApiRequest('image', { prompt: 'x', client_token: 'token-0001', reference_images: ['http://cdn/a.png'] }))
  // 平台上限 = happywan 单次生成上限 45 秒：45/31 合法、46 非法（具体模型仍由适配器按能力区间钳制）
  assert.equal(normalizeOpenApiRequest('video', { prompt: 'x', client_token: 'token-0001', duration: 45 }).params.duration, 45)
  assert.equal(normalizeOpenApiRequest('video', { prompt: 'x', client_token: 'token-0001', duration: 31 }).params.duration, 31)
  invalid(() => normalizeOpenApiRequest('video', { prompt: 'x', client_token: 'token-0001', duration: 46 }))
  invalid(() => normalizeOpenApiRequest('video', { prompt: 'x', client_token: 'token-0001', user_data: 'x'.repeat(5000) }))
})

test('业务哈希规范化键序，并排除 client_token 与 precheck_token', () => {
  const first = normalizeOpenApiRequest('image', { prompt: 'same', client_token: 'token-0001', precheck_token: 'one' })
  const second = normalizeOpenApiRequest('image', { prompt: 'same', client_token: 'token-0002', precheck_token: 'two' })
  assert.equal(businessRequestHash(first), businessRequestHash(second))
  assert.equal(openApiRequestHash({ b: 2, a: { d: 4, c: 3 } }), openApiRequestHash({ a: { c: 3, d: 4 }, b: 2 }))
})

test('API Key 使用 HMAC 哈希，明文与前缀不落库', () => {
  const first = newOpenApiKey()
  const second = newOpenApiKey()
  assert.match(first.fullKey, /^dm_[A-Za-z0-9_-]+$/)
  assert.equal(first.prefix, first.fullKey.slice(0, 12))
  assert.notEqual(first.fullKey, second.fullKey)
  assert.equal(hashOpenApiKey(first.fullKey), hashOpenApiKey(first.fullKey))
  assert.match(hashOpenApiKey(first.fullKey), /^[a-f0-9]{64}$/)
  assert.notEqual(hashOpenApiKey(first.fullKey), hashOpenApiKey(second.fullKey))
})

test('预检查令牌绑定主题、请求哈希与有效期，拒绝篡改和额外段', () => {
  const claims = { sub: '1:playground', request_hash: 'abc', exp: Math.floor(Date.now() / 1000) + 60 }
  const token = signPrecheckToken(claims)
  assert.equal(verifyPrecheckToken(token, claims), true)
  assert.equal(verifyPrecheckToken(token, { ...claims, request_hash: 'other' }), false)
  assert.equal(verifyPrecheckToken(`${token}.extra`, claims), false)
  assert.equal(verifyPrecheckToken(`${token.slice(0, -1)}x`, claims), false)
  const expired = { ...claims, exp: Math.floor(Date.now() / 1000) - 1 }
  assert.equal(verifyPrecheckToken(signPrecheckToken(expired), expired), false)
})

test('回调签名可复现且常量时间比较，密钥密文防篡改', () => {
  const body = '{"event_id":"e1"}'
  const signature = signCallbackBody('123', body, 'secret')
  assert.equal(signature, signCallbackBody('123', body, 'secret'))
  assert.match(signature, /^[a-f0-9]{64}$/)
  assert.equal(safeHexEqual(signature, signature), true)
  assert.equal(safeHexEqual(signature, '00'), false)
  assert.equal(safeHexEqual('zz', 'zz'), false)
  const encrypted = encryptCallbackSecret('callback-secret')
  assert.equal(decryptCallbackSecret(encrypted), 'callback-secret')
  const parts = encrypted.split('.')
  parts[3] = `${parts[3][0] === 'A' ? 'B' : 'A'}${parts[3].slice(1)}`
  assert.throws(() => decryptCallbackSecret(parts.join('.')))
  assert.throws(() => decryptCallbackSecret(`${encrypted}.extra`))
})

test('回调 URL 仅允许清单内 HTTPS 443 主机，且拒绝凭据和片段', () => {
  process.env.OPEN_CALLBACK_ALLOWED_HOSTS = 'hooks.example.com'
  assert.equal(validateCallbackUrl('https://hooks.example.com/callback').pathname, '/callback')
  invalid(() => validateCallbackUrl('http://hooks.example.com/callback'))
  invalid(() => validateCallbackUrl('https://hooks.example.com:444/callback'))
  invalid(() => validateCallbackUrl('https://user:pass@hooks.example.com/callback'))
  invalid(() => validateCallbackUrl('https://hooks.example.com/callback#secret'))
  invalid(() => validateCallbackUrl('https://evil.example/callback'))
})

test('公网 IP 判定覆盖私网、保留地址与 IPv4 映射 IPv6', () => {
  for (const address of ['8.8.8.8', '1.1.1.1', '2001:4860:4860::8888']) assert.equal(isPublicAddress(address), true, address)
  for (const address of ['127.0.0.1', '10.0.0.1', '169.254.1.1', '100.64.0.1', '192.0.2.1', '::1', 'fc00::1', '::ffff:127.0.0.1']) {
    assert.equal(isPublicAddress(address), false, address)
  }
})

test('IP pinning lookup 兼容 Node 的单地址、all 数组与 IP 族约束回调', () => {
  const lookup = pinnedLookup('127.0.0.1')
  let single
  lookup('callback.test', { family: 4 }, (err, address, family) => { single = { err, address, family } })
  assert.deepEqual(single, { err: null, address: '127.0.0.1', family: 4 })
  let all
  lookup('callback.test', { all: true }, (err, addresses) => { all = { err, addresses } })
  assert.deepEqual(all, { err: null, addresses: [{ address: '127.0.0.1', family: 4 }] })
  let mismatch
  lookup('callback.test', { family: 6 }, err => { mismatch = err })
  assert.equal(mismatch?.message, '回调地址 IP 族不匹配')
})

test('提示词元数据与任务日志脱敏覆盖嵌套供应商文本块', () => {
  const prompt = 'U7S4_PROMPT_CANARY 海边日落'
  const digest = createHash('sha256').update(prompt).digest('hex')
  assert.deepEqual(promptMetadata(prompt), { length: prompt.length, sha256: digest })
  assert.equal(isPromptKey('negativePrompt'), true)
  assert.equal(isPromptKey('extended_prompt'), true)
  assert.equal(isPromptKey('message'), false)

  const cleaned = sanitizeValue({
    headers: { Authorization: 'Bearer provider-secret' },
    notify_address: 'https://callback.test/secret-hook',
    body: {
      content: [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: 'https://cdn.example/image.png' } },
      ],
      input: { prompt, negative_prompt: 'U7S4_NEGATIVE_CANARY', keep: 'visible' },
      message: { content: prompt },
    },
  })
  const serialized = JSON.stringify(cleaned)
  assert.equal(serialized.includes(prompt), false)
  assert.equal(serialized.includes('U7S4_NEGATIVE_CANARY'), false)
  assert.equal(serialized.includes('provider-secret'), false)
  assert.equal(serialized.includes('callback.test'), false)
  assert.deepEqual(cleaned.body.content[0].text, { length: prompt.length, sha256: digest })
  assert.deepEqual(cleaned.body.input.prompt, { length: prompt.length, sha256: digest })
  assert.deepEqual(cleaned.body.content, [
    { type: 'text', text: { length: prompt.length, sha256: digest } },
    { type: 'image_url', image_url: { url: 'https://cdn.example/image.png' } },
  ])
  assert.deepEqual(cleaned.body.message.content, { length: prompt.length, sha256: digest })
  assert.equal(cleaned.body.input.keep, 'visible')
})

test('产物宽限期限制在 30 秒至 1 小时，过期或非法完成时间稳定失败', () => {
  assert.equal(openOutputGraceMs(undefined), 600_000)
  assert.equal(openOutputGraceMs('1'), 30_000)
  assert.equal(openOutputGraceMs(String(2 * 60 * 60_000)), 3_600_000)
  assert.equal(openOutputGraceMs('bad'), 600_000)
  const completed = new Date(1_000_000).toISOString()
  assert.equal(outputWaitExpired(completed, 1_000_000 + 599_999, 600_000), false)
  assert.equal(outputWaitExpired(completed, 1_000_000 + 600_000, 600_000), true)
  assert.equal(outputWaitExpired(null, 1_000_000, 600_000), true)
})

test('Range 解析支持闭区间、后缀并区分非法与不可满足', () => {
  assert.equal(parseByteRange(undefined, 10), null)
  assert.deepEqual(parseByteRange('bytes=0-3', 10), { start: 0, end: 3 })
  assert.deepEqual(parseByteRange('bytes=7-', 10), { start: 7, end: 9 })
  assert.deepEqual(parseByteRange('bytes=8-99', 10), { start: 8, end: 9 })
  assert.deepEqual(parseByteRange('bytes=-3', 10), { start: 7, end: 9 })
  assert.equal(parseByteRange('bytes=-0', 10), 'invalid')
  assert.equal(parseByteRange('bytes=10-11', 10), 'unsatisfiable')
  assert.equal(parseByteRange('items=0-1', 10), 'invalid')
})

test('公开 DTO 隐藏 dispatching，并为 Playground 生成 JWT 产物地址', () => {
  assert.equal(publicJobStatus('dispatching'), 'queued')
  assert.equal(publicJobStatus('succeeded'), 'succeeded')
  const output = {
    outputId: 'out-1', kind: 'image', mimeType: 'image/png', sizeBytes: 10,
    sha256: 'a'.repeat(64), createdAt: '2026-01-01T00:00:00.000Z',
  }
  assert.match(openOutputDto(output, 'job-1', 'playground').content_url, /^\/api\/v1\/playground\/jobs\/job-1\/outputs\/out-1\/content$/)
  assert.match(openOutputDto(output, 'job-1', 'open').content_url, /^\/open\/v1\/jobs\/job-1\/outputs\/out-1\/content$/)
  const dto = openJobDto({
    jobId: 'job-1', status: 'dispatching', kind: 'image', clientToken: 'token-0001', userDataJson: null,
    provider: null, model: null, errorCode: null, errorMessage: null, source: 'playground',
    createdAt: output.createdAt, updatedAt: output.createdAt, completedAt: null,
  }, [output])
  assert.equal(dto.status, 'queued')
  assert.deepEqual(dto.outputs[0].content_url, '/api/v1/playground/jobs/job-1/outputs/out-1/content')
})

test('开放 API 开关默认关闭，启用时校验密钥，关闭时返回 503', () => {
  delete process.env.OPEN_API_ENABLED
  assert.equal(isOpenApiEnabled(), false)
  assert.throws(() => assertOpenApiEnabled(), err => err instanceof OpenApiError && err.status === 503)
  process.env.OPEN_API_ENABLED = 'true'
  assert.equal(isOpenApiEnabled(), true)
  assert.doesNotThrow(() => assertOpenApiEnabled())
  delete process.env.OPEN_API_HASH_SECRET
  assert.throws(() => assertOpenApiEnabled(), /OPEN_API_HASH_SECRET/)
  process.env.OPEN_API_HASH_SECRET = originalEnv.hash || 'u7-test-hash-secret'
})
