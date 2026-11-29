import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

const events = read('src/services/open-api-events.ts')
const callbacks = read('src/services/open-api-callbacks.ts')
const callbackUrl = read('src/utils/open-api-callback-url.ts')

test('终态事件仅对有 Key、有回调地址的作业写入 outbox', () => {
  assert.match(events, /if \(!job\.apiKeyId \|\| !job\.notifyAddress \|\| !\['succeeded', 'failed'\]\.includes\(job\.status\)\) return/)
  assert.match(events, /job\.status === 'succeeded' \? 'job\.succeeded' : 'job\.failed'/)
  assert.match(events, /nextAttemptAt: timestamp/)
  assert.match(events, /payloadJson: JSON\.stringify/)
  assert.match(events, /job: openJobDto\(job, outputs\)/)
})

test('回调投递使用原 event_id、时间戳与 raw body HMAC 签名', () => {
  assert.match(callbacks, /signCallbackBody\(timestamp, event\.payloadJson, callbackSecretFor\(key\)\)/)
  assert.match(callbacks, /'x-dramamill-event-id': event\.eventId/)
  assert.match(callbacks, /'x-dramamill-timestamp': timestamp/)
  assert.match(callbacks, /'x-dramamill-signature': `v1=\$\{signature\}`/)
  assert.match(callbacks, /status < 200 \|\| status >= 300/)
  assert.match(callbacks, /status: 'delivered', deliveredAt: now\(\), lastError: null/)
})

test('SSRF 防护要求 HTTPS 443、主机清单、公网 DNS 与 IP pinning', () => {
  assert.match(callbackUrl, /url\.protocol !== 'https:'/)
  assert.match(callbackUrl, /url\.port !== '' && url\.port !== '443'/)
  assert.match(callbackUrl, /url\.username \|\| url\.password \|\| url\.hash/)
  assert.match(callbackUrl, /allowedHosts\(\)\.has\(host\)/)
  assert.match(callbackUrl, /rows\.some\(row => !isPublicAddress\(row\.address\)\)/)
  assert.match(callbackUrl, /servername: url\.hostname/)
  assert.match(callbackUrl, /lookup: pinnedLookup\(address\)/)
  assert.match(callbackUrl, /if \(lookupOptions\.all\)/)
  assert.match(callbackUrl, /done\(null, \[\{ address, family \}\]\)/)
  assert.match(callbacks, /const addresses = await resolvePublicAddresses\(url\.hostname\)/)
  assert.match(callbacks, /postPinnedHttps\(url, addresses/)
  assert.doesNotMatch(callbackUrl, /redirect|agent: false/)
})

test('回调失败按退避策略重试，第六次进入死信且错误信息脱敏', () => {
  assert.match(callbacks, /const RETRY_DELAYS_MS = \[30_000, 120_000, 600_000, 3_600_000, 21_600_000\]/)
  assert.match(callbacks, /const MAX_ATTEMPTS = 6/)
  assert.match(callbacks, /if \(attemptCount >= MAX_ATTEMPTS\)/)
  assert.match(callbacks, /status: 'dead', attemptCount/)
  assert.match(callbacks, /nextAttemptAt: new Date\(Date\.now\(\) \+ delay\)\.toISOString\(\)/)
  assert.match(callbacks, /return '回调投递失败'/)
  assert.match(callbacks, /message\.slice\(0, 500\)/)
})

test('Key 失效回调直接死信，待投递扫描按到期时间有界批量执行', () => {
  assert.match(callbacks, /key\.revokedAt \|\| \(key\.expiresAt/)
  assert.match(callbacks, /markDead\(event, 'API Key 已失效'\)/)
  assert.match(callbacks, /eq\(schema\.openJobEvents\.status, 'pending'\)/)
  assert.match(callbacks, /lte\(schema\.openJobEvents\.nextAttemptAt, now\(\)\)/)
  assert.match(callbacks, /orderBy\(asc\(schema\.openJobEvents\.nextAttemptAt\)\)\.limit\(20\)/)
  assert.match(callbacks, /innerJoin\(schema\.apiKeys, eq\(schema\.apiKeys\.id, schema\.openJobs\.apiKeyId\)\)/)
})

test('死信列表与重放绑定用户，重放保留原 event_id 并重置投递状态', () => {
  assert.match(callbacks, /eq\(schema\.openJobs\.userId, userId\)/)
  assert.match(callbacks, /eq\(schema\.openJobEvents\.eventId, eventId\)/)
  assert.match(callbacks, /eq\(schema\.openJobEvents\.status, 'dead'\)/)
  assert.match(callbacks, /status: 'pending', attemptCount: 0, nextAttemptAt: now\(\), lastError: null/)
  const update = callbacks.slice(callbacks.indexOf('await db.update(schema.openJobEvents).set({', callbacks.indexOf('export async function replayCallbackEvent')))
  const updateEnd = update.indexOf('}).where(eq(schema.openJobEvents.id, row.id))')
  assert.ok(updateEnd > 0)
  assert.doesNotMatch(update.slice(0, updateEnd), /eventId:|event_id:/)
  assert.doesNotMatch(update.slice(0, updateEnd), /insert\(schema\.openJobEvents\)/)
})

test('回调 Worker 单飞、可停止且定时器不阻止进程退出', () => {
  assert.match(callbacks, /if \(delivering\) return/)
  assert.match(callbacks, /delivering = true/)
  assert.match(callbacks, /finally \{[\s\S]*?delivering = false/)
  assert.match(callbacks, /callbackTimer\.unref\(\)/)
  assert.match(callbacks, /export function stopOpenJobCallbackWorker/)
})
