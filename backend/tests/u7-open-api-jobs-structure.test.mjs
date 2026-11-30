import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const repoRoot = new URL('../../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')
const readRepo = path => readFileSync(new URL(path, repoRoot), 'utf8')

const schema = read('src/db/schema-open-api.ts')
const ddl = read('src/db/mysql-schema-open-api.ts')
const migrations = read('src/db/migrations-columns.ts')
const idempotency = read('src/services/open-api-idempotency.ts')
const jobs = read('src/services/open-api-jobs.ts')
const sync = read('src/services/open-api-sync.ts')

test('U7 五张表具备租户、Key、作业与回调索引', () => {
  for (const table of ['apiKeys', 'apiKeyRateWindows', 'openJobs', 'openOutputs', 'openJobEvents']) {
    assert.match(schema, new RegExp(`export const ${table} = mysqlTable`))
  }
  assert.match(schema, /uniqueIndex\('uk_api_keys_key_hash'\)/)
  assert.match(schema, /uniqueIndex\('uk_open_jobs_key_token'\)/)
  assert.match(schema, /uniqueIndex\('uk_open_outputs_output_id'\)/)
  assert.match(schema, /uniqueIndex\('uk_open_job_events_job_type'\)/)
  assert.match(schema, /index\('idx_open_jobs_user_token'\)\.on\(t\.userId, t\.source, t\.clientToken\)/)
  assert.match(schema, /index\('idx_open_jobs_status_updated'\)/)
  assert.match(schema, /index\('idx_open_job_events_due'\)/)
})

test('MySQL DDL 与幂等迁移同步 Playground 查重索引，不新增 baseline 豁免', () => {
  assert.match(ddl, /INDEX idx_open_jobs_user_token \(user_id, source, client_token\)/)
  assert.match(migrations, /ensureIndex\(pool, 'open_jobs', 'idx_open_jobs_user_token', 'user_id, source, client_token'\)/)
  assert.match(readRepo('docker/init.sql'), /INDEX idx_open_jobs_user_token \(user_id, source, client_token\)/)
  assert.match(migrations, /ensureColumn\(pool, 'sys_task', 'open_job_id'/)
  assert.match(migrations, /ensureColumn\(pool, 'usage_records', 'open_job_id'/)
  assert.match(migrations, /ensureColumn\(pool, 'audit_logs', 'open_job_id'/)
})

test('Playground 同 token 重试先锁用户再查重，冲突请求返回 409', () => {
  assert.match(idempotency, /async function createForPlayground/)
  assert.match(idempotency, /from\(schema\.users\)[\s\S]*?for\('update'\)/)
  assert.match(idempotency, /eq\(schema\.openJobs\.userId, principal\.userId\)/)
  assert.match(idempotency, /eq\(schema\.openJobs\.source, principal\.source\)/)
  assert.match(idempotency, /isNull\(schema\.openJobs\.apiKeyId\)/)
  assert.match(idempotency, /eq\(schema\.openJobs\.clientToken, prepared\.request\.clientToken!\)/)
  assert.match(idempotency, /if \(existing\.requestHash !== requestHash\)/)
  assert.match(idempotency, /IDEMPOTENCY_CONFLICT/)
  assert.match(idempotency, /return \{ job: existing, created: false \}/)
  assert.match(idempotency, /if \(principal\.apiKeyId == null\) return createForPlayground/)
  assert.doesNotMatch(idempotency, /return \{ job: await insertJob\(principal/)
})

test('API Key 幂等锁绑定 Key 行，并在锁内检查在途上限', () => {
  assert.match(idempotency, /from\(schema\.apiKeys\)[\s\S]*?for\('update'\)/)
  assert.match(idempotency, /key\.userId !== principal\.userId/)
  assert.match(idempotency, /eq\(schema\.openJobs\.apiKeyId, principal\.apiKeyId\)/)
  assert.match(idempotency, /inArray\(schema\.openJobs\.status, \['queued', 'dispatching', 'running'\]\)/)
  assert.match(idempotency, />= key\.maxActiveJobs/)
  assert.match(idempotency, /RATE_LIMITED/)
})

test('作业先落库再派发，崩溃窗口通过 open_job_id 收养已有 sys_task', () => {
  assert.match(jobs, /const \{ job \} = await createOpenJobRecord/)
  assert.match(jobs, /await dispatchOpenJob\(job\.id\)/)
  assert.match(jobs, /eq\(schema\.openJobs\.status, 'queued'\), isNull\(schema\.openJobs\.taskId\)/)
  assert.match(jobs, /findOpenJobTaskId\(job\.id\)/)
  assert.match(jobs, /createGenerationTask\(job, request\)/)
  assert.match(jobs, /taskId = await findOpenJobTaskId\(job\.id\)/)
  assert.match(jobs, /openJobId: job\.id/)
  assert.match(jobs, /source: job\.source/)
  assert.match(jobs, /SUBMIT_FAILED/)
})

test('重启恢复只重排超过两分钟的 dispatching 作业，并限制单轮数量', () => {
  assert.match(jobs, /Date\.now\(\) - 2 \* 60_000/)
  assert.match(jobs, /eq\(schema\.openJobs\.status, 'dispatching'\), isNull\(schema\.openJobs\.taskId\)/)
  assert.match(jobs, /status: 'queued'/)
  assert.match(jobs, /\.limit\(50\)/)
  assert.match(jobs, /for \(const job of jobs\) await dispatchOpenJob\(job\.id\)/)
})

test('同步 Worker 锁定终态、校验任务归属，并在产物宽限期后稳定失败', () => {
  assert.match(sync, /for\('update'\)/)
  assert.match(sync, /locked\.taskId != null && locked\.taskId !== task\.id/)
  assert.match(sync, /OUTPUT_NOT_FOUND[\s\S]*?OUTPUT_NOT_READY/)
  assert.match(sync, /outputWaitExpired\(task\.completedAt \|\| task\.updatedAt, Date\.now\(\), graceMs\)/)
  assert.match(sync, /OUTPUT_UNAVAILABLE/)
  assert.match(sync, /safeFailureMessage/)
  assert.match(sync, /status: 'running', provider: task\.provider, model: task\.model/)
  assert.match(sync, /syncTimer\.unref\(\)/)
})

test('作业与产物查询同时绑定用户、来源和 Key 所有权，实际费用按租户汇总', () => {
  assert.match(jobs, /eq\(schema\.openJobs\.userId, principal\.userId\)/)
  assert.match(jobs, /eq\(schema\.openJobs\.source, principal\.source\)/)
  assert.match(jobs, /principal\.apiKeyId == null[\s\S]*?isNull\(schema\.openJobs\.apiKeyId\)/)
  assert.match(jobs, /eq\(schema\.usageRecords\.userId, userId\)/)
  assert.match(jobs, /inArray\(schema\.usageRecords\.openJobId, jobIds\)/)
  assert.match(jobs, /price_missing: rows\.some/)
  const outputs = read('src/services/open-api-outputs.ts')
  assert.match(outputs, /eq\(schema\.openJobs\.userId, principal\.userId\)/)
  assert.match(outputs, /eq\(schema\.openJobs\.source, principal\.source\)/)
  assert.match(outputs, /eq\(schema\.openOutputs\.outputId, outputId\)/)
})

test('公开路由仅对新预检/提交检查开关，历史读取保持可用', () => {
  const routes = read('src/routes/open/v1/jobs.ts')
  assert.equal((routes.match(/assertOpenApiEnabled\(\)/g) || []).length, 3)
  const getRoute = routes.slice(routes.indexOf("jobs.get('/:job_id'"))
  assert.doesNotMatch(getRoute, /assertOpenApiEnabled/)
  const outputs = read('src/routes/open/v1/outputs.ts')
  assert.doesNotMatch(outputs, /assertOpenApiEnabled/)
  const playground = read('src/routes/playground.ts')
  const principal = read('src/services/playground-principal.ts')
  assert.match(playground, /canvasPrincipal\(c\)/)
  assert.match(principal, /apiKeyId: null/)
  assert.match(principal, /source: 'playground'/)
  assert.match(principal, /scopes: \[\.\.\.OPEN_API_SCOPES\]/)
})

test('OpenAPI 3.1 在鉴权前公开，五个操作与统一错误契约齐全', () => {
  const index = read('src/routes/open/v1/index.ts')
  assert.ok(index.indexOf("openV1.get('/openapi.json'") < index.indexOf("openV1.use('*', openApiAuth)"))
  const document = read('src/routes/open/v1/openapi.ts')
  assert.match(document, /openapi: '3\.1\.0'/)
  for (const path of ['/jobs/precheck', '/jobs/images', '/jobs/videos', '/jobs/{job_id}', '/jobs/{job_id}/outputs/{output_id}/content']) {
    assert.ok(document.includes(`'${path}'`), path)
  }
  assert.match(document, /ApiKeyAuth/)
  assert.match(document, /request_id: \{ type: 'string' \}/)
  assert.match(document, /private, no-store/)
})

test('启动时校验密钥并恢复开放作业，两个 Worker 均支持停止和单飞', () => {
  const index = read('src/index.ts')
  assert.match(index, /if \(isOpenApiEnabled\(\)\) assertOpenApiSecrets\(\)/)
  assert.match(index, /recoverPendingOpenJobs\(\)/)
  assert.match(index, /startOpenJobSyncWorker\(\)/)
  assert.match(index, /startOpenJobCallbackWorker\(\)/)
  assert.match(sync, /if \(syncing\) return/)
  assert.match(sync, /export function stopOpenJobSyncWorker/)
  const callbacks = read('src/services/open-api-callbacks.ts')
  assert.match(callbacks, /if \(delivering\) return/)
  assert.match(callbacks, /export function stopOpenJobCallbackWorker/)
})
