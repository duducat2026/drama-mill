import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

const api = read('app/api/playground.ts')
const openApi = read('app/api/openApi.ts')
const core = read('app/api/core.ts')
const composable = read('app/composables/usePlayground.ts')
const page = read('app/pages/playground.vue')
const canvasPage = read('app/pages/canvas.vue')
const workspace = read('app/components/canvas/CanvasWorkspace.vue')
const inspector = read('app/components/canvas/CanvasInspector.vue')
const composer = read('app/components/open-api/PlaygroundComposer.vue')
const card = read('app/components/open-api/PlaygroundJobCard.vue')

test('Playground API 覆盖预检、提交、列表、详情与产物契约类型', () => {
  assert.match(api, /precheck: .*'\/playground\/precheck'/)
  assert.match(api, /submit: .*'\/playground\/jobs'/)
  assert.match(api, /list: .*`\/playground\/jobs\?limit=\$\{limit\}`/)
  assert.match(api, /get: .*`\/playground\/jobs\/\$\{encodeURIComponent\(jobId\)}`/)
  assert.match(openApi, /export type OpenJobStatus = 'queued' \| 'running' \| 'succeeded' \| 'failed'/)
  assert.match(openApi, /usage: OpenJobUsage \| null/)
  assert.match(openApi, /price_missing: boolean/)
  assert.match(openApi, /content_url: string/)
})

test('统一 API 层兼容嵌套错误，并 suppress Playground 与凭证请求体日志', () => {
  assert.match(core, /error\?\.message \|\| json\?\.message/)
  assert.match(core, /error\?\.code \|\| json\?\.error_code/)
  assert.match(core, /error\?\.details \?\? json\?\.details/)
  assert.match(core, /path\.startsWith\('\/playground'\) \|\| path\.startsWith\('\/canvas'\) \|\| path\.startsWith\('\/open-api'\)/)
  assert.match(core, /try \{ return body \? JSON\.stringify\(body\) : undefined \} catch/)
})

test('提交保留失败重试 token，成功后清理，表单变化立即失效', () => {
  assert.match(composable, /if \(!clientToken\.value\) clientToken\.value = crypto\.randomUUID\(\)/)
  assert.match(composable, /client_token: clientToken\.value, precheck_token: precheck\.value\.precheck_token/)
  assert.match(composable, /clientToken\.value = ''/)
  assert.match(composable, /watch\(\[kind, \(\) => \(\{ \.\.\.form \}\)\], invalidatePrecheck, \{ deep: true \}\)/)
  const submit = composable.slice(composable.indexOf('async function submit()'), composable.indexOf('async function pollJobs()'))
  assert.doesNotMatch(submit, /catch[\s\S]*?clientToken\.value = ''/)
})

test('刷新预检仅在请求哈希变化时换 token，过期状态由响应式定时器更新', () => {
  assert.match(composable, /precheck\.value\.request_hash !== next\.request_hash\) clientToken\.value = ''/)
  assert.match(composable, /const nowMs = ref\(Date\.now\(\)\)/)
  assert.match(composable, /function schedulePrecheckExpiry/)
  assert.match(composable, /watch\(precheck, schedulePrecheckExpiry, \{ flush: 'post' \}\)/)
  assert.match(composable, /onBeforeUnmount\(clearPrecheckExpiryTimer\)/)
  assert.match(composable, /void nowMs\.value/)
  assert.match(composable, /if \(!precheck\.value \|\| isPrecheckExpired\(\)\)/)
})

test('轮询复用可见性暂停原语，页面隐藏不持续请求且卸载自动停止', () => {
  assert.match(composable, /useOverseasTaskPolling\(pollJobs, 2500\)/)
  assert.match(composable, /Promise\.allSettled/)
  assert.match(composable, /\['queued', 'running'\]/)
  const polling = read('app/composables/episode/useOverseasTaskPolling.ts')
  assert.match(polling, /document\.hidden/)
  assert.match(polling, /visibilitychange/)
  assert.match(polling, /onBeforeUnmount\(stop\)/)
})

test('在线画布完整接线预检、确认提交和过期禁用，旧页面重定向', () => {
  assert.match(page, /definePageMeta\(\{ redirect: '\/canvas' \}\)/)
  assert.match(canvasPage, /<CanvasWorkspace/)
  assert.match(workspace, /<CanvasInspector/)
  assert.match(workspace, /@precheck="generationView\.runPrecheck"/)
  assert.match(workspace, /@submit="generationView\.submit"/)
  assert.match(inspector, /:disabled="!precheck \|\| precheckExpired \|\| prechecking \|\| submitting"/)
  assert.match(inspector, /precheckExpired \? t\('canvas\.precheckExpired'\)/)
})

test('鉴权产物必须携带 JWT 并以 Blob 预览，严格限制内容地址', () => {
  assert.match(openApi, /fetchPlaygroundOutput/)
  assert.match(openApi, /\^\\\/api\\\/v1\\\/playground\\\/jobs\\\/\[A-Za-z0-9_-\]\+\\\/outputs\\\/\[A-Za-z0-9_-\]\+\\\/content\$/)
  assert.match(openApi, /headers: authHeaders\(\)/)
  assert.match(openApi, /fetch\(contentUrl, \{ headers: authHeaders\(\) \}\)/)
  assert.doesNotMatch(openApi, /fetch\(`\$\{BASE\}\$\{contentUrl\}`/)
  assert.match(openApi, /return response\.blob\(\)/)
  assert.match(card, /fetchPlaygroundOutput\(output\.content_url\)/)
  assert.match(card, /URL\.createObjectURL\(blob\)/)
  assert.match(card, /URL\.revokeObjectURL/)
  assert.doesNotMatch(card, /:src="output\.content_url"|src="job\.outputs/)
})

test('产物异步加载防止竞态，失败与成功分支都有明确类型', () => {
  assert.match(card, /const sequence = \+\+loadSequence/)
  assert.match(card, /if \(sequence !== loadSequence\)/)
  assert.match(card, /Array<\{ id: string; url\?: string; error\?: string \}>/)
  assert.match(card, /onBeforeUnmount\(\(\) => \{ loadSequence\+\+; revokeAssets\(\) \}\)/)
  assert.match(card, /job\.usage\.price_missing/)
})

test('在线画布拥有一级导航与独立页面元数据', () => {
  assert.match(read('app/layouts/default.vue'), /<CommonAppHeaderNav \/>/)
  assert.match(read('app/components/common/AppHeaderNav.vue'), /to="\/canvas"/)
  assert.match(canvasPage, /useHead\(\{ title: '在线画布 - Drama Mill' \}\)/)
})
