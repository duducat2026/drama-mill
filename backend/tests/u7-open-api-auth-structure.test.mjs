import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

const auth = read('src/middleware/open-api-auth.ts')
const keys = read('src/services/open-api-keys.ts')
const rate = read('src/services/open-api-rate-limit.ts')
const audit = read('src/middleware/open-api-audit.ts')
const sharedAudit = read('src/middleware/audit.ts')
const taskLogger = read('src/utils/task-logger.ts')
const routes = read('src/routes/open-api-keys.ts')
const callbacks = read('src/services/open-api-callbacks.ts')

test('Bearer Key 与 JWT 用户域分离，撤销、过期和用户状态均被拒绝', () => {
  assert.match(auth, /\^Bearer \(dm_\[A-Za-z0-9_-\]\+\)\$/)
  assert.match(auth, /getApiKeyByFullKey\(match\[1\]\)/)
  assert.match(auth, /key\.revokedAt\) throw new OpenApiError\('KEY_REVOKED'/)
  assert.match(auth, /key\.expiresAt && Date\.parse\(key\.expiresAt\) <= Date\.now\(\)/)
  assert.match(auth, /!user \|\| user\.status !== 'active'/)
  assert.match(auth, /source: 'open'/)
  assert.match(auth, /await assertRateLimit\(key\.id, key\.rateLimitPerMinute\)/)
  assert.match(auth, /lastUsedAt/)
  assert.doesNotMatch(auth, /jwt\.verify|authMiddleware/)
})

test('每个公开操作独立校验 scope，Playground 仅作为内部主体放行', () => {
  assert.match(auth, /INSUFFICIENT_SCOPE/)
  assert.match(auth, /principal\.scopes\.includes\(scope\)/)
  assert.match(auth, /principal\.source !== 'playground'/)
  const jobs = read('src/routes/open/v1/jobs.ts')
  assert.match(jobs, /requireOpenApiScope\(principal, 'jobs:precheck'\)/)
  assert.match(jobs, /requireOpenApiScope\(principal, 'jobs:submit'\)/)
  assert.match(jobs, /requireOpenApiScope\(principal, 'jobs:read'\)/)
  const outputs = read('src/routes/open/v1/outputs.ts')
  assert.match(outputs, /requireOpenApiScope\(principal, 'outputs:read'\)/)
})

test('API Key 只存 HMAC 哈希与加密回调密钥，创建时限制权限和策略边界', () => {
  assert.match(keys, /keyHash: hashOpenApiKey\(fullKey\)/)
  assert.match(keys, /callbackSecretCiphertext: encryptCallbackSecret\(callbackSecret\)/)
  assert.match(keys, /scopesJson: JSON\.stringify\(\[\.\.\.new Set\(input\.scopes\)\]\)/)
  assert.match(keys, /const rateLimit = bounded\(input\.rate_limit_per_minute, 60, 1, 300\)/)
  assert.match(keys, /const maxActiveJobs = bounded\(input\.max_active_jobs, 5, 1, 20\)/)
  assert.match(keys, /rateLimitPerMinute: rateLimit/)
  assert.match(keys, /maxActiveJobs,/)
  assert.match(keys, /date\.getTime\(\) <= Date\.now\(\)/)
  assert.doesNotMatch(keys, /fullKey: row\.fullKey|api_key: row\./)
  assert.match(keys, /status: row\.revokedAt \? 'revoked' : expired \? 'expired' : 'active'/)
})

test('Key 列表、撤销和回调查询都绑定当前用户与工作室，避免跨租户访问', () => {
  assert.match(keys, /function apiKeyScopeCondition\(userId: number, workspaceId\?: number \| null, workspaceType\?: 'personal' \| 'team' \| null\)/)
  assert.match(keys, /const conditions = \[eq\(schema\.apiKeys\.userId, userId\)\]/)
  assert.match(keys, /workspaceType === 'personal'/)
  assert.match(keys, /or\(eq\(schema\.apiKeys\.workspaceId, workspaceId\), isNull\(schema\.apiKeys\.workspaceId\)\)/)
  assert.match(keys, /\.where\(apiKeyScopeCondition\(userId, workspaceId, workspaceType\)\)/)
  assert.match(keys, /\.where\(and\(eq\(schema\.apiKeys\.id, id\), apiKeyScopeCondition\(userId, workspaceId, workspaceType\)\)\)/)
  assert.match(routes, /listApiKeys\(c\.get\('user'\)\.id, workspace\.id, workspace\.type\)/)
  assert.match(routes, /createApiKey\(c\.get\('user'\)\.id, body as CreateApiKeyInput, c\.get\('workspace'\)\.id\)/)
  assert.match(routes, /revokeApiKey\(c\.get\('user'\)\.id, id, workspace\.id, workspace\.type\)/)
  assert.match(routes, /listCallbackEvents\(\s*c\.get\('user'\)\.id[^\n]*workspace\.id, workspace\.type/)
  assert.match(routes, /replayCallbackEvent\(c\.get\('user'\)\.id, c\.req\.param\('event_id'\), workspace\.id, workspace\.type\)/)
  assert.match(callbacks, /jobScopeCondition\(workspaceId, workspaceType\)/)
})

test('限流使用原子 upsert，超限返回 Retry-After 所需的重试秒数', () => {
  assert.match(rate, /onDuplicateKeyUpdate/)
  assert.match(rate, /request_count \+ 1/)
  assert.match(rate, /if \(used > limit\)/)
  assert.match(rate, /retry_after: rateLimitRetryAfter\(\)/)
  assert.match(rate, /60 - Math\.floor\(\(Date\.now\(\) % 60_000\) \/ 1000\)/)
  assert.match(read('src/services/open-api-errors.ts'), /c\.header\('Retry-After'/)
})

test('开放 API 审计只写元数据，不记录 Key、提示词、回调地址或正文', () => {
  assert.match(audit, /detail: JSON\.stringify\(\{ request_id: principal\.requestId, job_id: publicJobId, api_key_id: principal\.apiKeyId \}\)/)
  assert.match(audit, /role: 'api_key'/)
  assert.match(audit, /openJobId,/)
  assert.match(audit, /workspaceId: principal\.workspaceId/)
  assert.doesNotMatch(audit, /c\.req\.text\(|prompt|notify_address|authorization|callback_secret/)
})

test('Playground 审计与任务载荷递归隐藏提示词、凭证和回调地址', () => {
  assert.match(sharedAudit, /authorization.*notify_\?address/)
  assert.match(sharedAudit, /else if \(isPromptKey\(key\)\)/)
  assert.match(sharedAudit, /promptMetadata\(item\)/)
  assert.match(sharedAudit, /return '\[invalid-json\]'/)
  assert.match(taskLogger, /export function sanitizeValue/)
  assert.match(taskLogger, /blockType === 'text' || blockType === 'input_text'/)
  assert.match(taskLogger, /text: promptMetadata\(record\.text\)/)
  assert.match(taskLogger, /lower === 'content' && typeof raw === 'string'/)
  assert.match(taskLogger, /notifyaddress/)
})

test('凭证明文仅创建响应出现一次，状态接口公开 scope 与 OpenAPI 地址', () => {
  assert.match(routes, /api_key: created\.fullKey/)
  assert.match(routes, /callback_secret: created\.callbackSecret/)
  assert.match(routes, /明文 API Key 与回调签名密钥仅展示一次/)
  assert.match(routes, /enabled: isOpenApiEnabled\(\), scopes: OPEN_API_SCOPES, openapi_url: '\/open\/v1\/openapi\.json'/)
  const dto = keys.slice(keys.indexOf('export function toApiKeyDto'), keys.indexOf('export async function revokeApiKey'))
  assert.doesNotMatch(dto, /fullKey|callbackSecret|keyHash|callbackSecretCiphertext/)
})
