import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

const api = read('app/api/openApi.ts')
const keys = read('app/composables/useOpenApiKeys.ts')
const manager = read('app/components/open-api/OpenApiKeyManager.vue')
const form = read('app/components/open-api/OpenApiKeyForm.vue')
const credential = read('app/components/open-api/OpenApiCredentialDialog.vue')
const events = read('app/components/open-api/OpenApiCallbackEvents.vue')

test('凭证 API 覆盖状态、Key 增删查、死信列表与重放', () => {
  assert.match(api, /status: .*'\/open-api\/status'/)
  assert.match(api, /keys: .*'\/open-api\/keys'/)
  assert.match(api, /createKey: .*'\/open-api\/keys'/)
  assert.match(api, /revokeKey: .*\/open-api\/keys\/\$\{id\}\/revoke/)
  assert.match(api, /callbackEvents: .*status=\$\{encodeURIComponent\(status\)\}/)
  assert.match(api, /replayCallback: .*encodeURIComponent\(eventId\)/)
  assert.deepEqual([...api.matchAll(/'(jobs:[^']+|outputs:read)'/g)].map(match => match[1]), [
    'jobs:precheck', 'jobs:submit', 'jobs:read', 'outputs:read',
  ])
})

test('Key 创建校验非空名称与 scope，策略值有界面边界', () => {
  assert.match(keys, /const canCreate = computed\(\(\) => !!form\.name\.trim\(\) && form\.scopes\.length > 0\)/)
  assert.match(keys, /scopes: \[\.\.\.OPEN_API_SCOPES\]/)
  assert.match(keys, /form\.scopes = checked/)
  assert.match(keys, /rate_limit_per_minute: Number\(form\.rate_limit_per_minute\)/)
  assert.match(keys, /max_active_jobs: Number\(form\.max_active_jobs\)/)
  assert.match(form, /min="1" max="300"/)
  assert.match(form, /min="1" max="20"/)
  assert.match(form, /v-for="scope in scopes"/)
})

test('一次性凭证弹层要求确认保存，并分别复制 API Key 与回调密钥', () => {
  assert.match(credential, /<Teleport to="body">/)
  assert.match(credential, /credentials\.api_key/)
  assert.match(credential, /credentials\.callback_secret/)
  assert.match(credential, /v-model="acknowledged"/)
  assert.match(credential, /:disabled="!acknowledged"/)
  assert.match(credential, /t\('openApi\.keys\.credentialWarning'\)/)
  assert.doesNotMatch(credential, /credentials\.warning/)
  assert.match(credential, /watch\(\(\) => props\.credentials, value => \{ if \(value\) acknowledged\.value = false \}\)/)
})

test('撤销与死信重放具备 busy 防重、确认弹层和结果刷新', () => {
  assert.match(keys, /if \(!revokeTarget\.value \|\| revoking\.value\) return/)
  assert.match(keys, /await openApiAPI\.revokeKey/)
  assert.match(keys, /await load\(\)/)
  assert.match(keys, /if \(replayingId\.value\) return/)
  assert.match(keys, /await openApiAPI\.replayCallback/)
  assert.match(manager, /:loading-text="t\('openApi\.keys\.revoking'\)"/)
  assert.match(manager, /<OpenApiCallbackEvents/)
  assert.match(events, /:disabled="!!replayingId"/)
  assert.match(events, /@click="\$emit\('replay', event\.event_id\)"/)
})

test('设置中心开放 API tab 可刷新路由，顶栏提供一级入口', () => {
  const settings = read('app/pages/settings.vue')
  assert.match(settings, /id: 'open-api', label: t\('openApi\.keys\.tab'\)/)
  assert.match(settings, /<LazyOpenApiKeyManager v-else-if="tab === 'open-api'"/)
  assert.match(read('app/composables/settings/useSettingsPage.js'), /'open-api'/)
  assert.match(read('app/components/common/AppHeaderNav.vue'), /to="\/playground"/)
})

test('中英文 U7 文案完整拆分，Teleport 弹层拥有独立主题变量', () => {
  const zh = read('app/i18n/locales/zh-u7.ts')
  const en = read('app/i18n/locales/en-u7.ts')
  for (const key of ['playground', 'keys', 'scopes', 'scopeHints', 'jobStatus', 'keyStatus']) {
    assert.match(zh, new RegExp(`^    ${key}: \\{`, 'm'))
    assert.match(en, new RegExp(`^    ${key}: \\{`, 'm'))
  }
  assert.match(zh, /\{name\}/)
  assert.match(en, /\{name\}/)
  assert.match(zh, /\{count\}/)
  assert.match(en, /\{count\}/)
  assert.match(read('app/assets/styles/open-api.css'), /\.pg-page, \.oa-manager, \.oa-dialog/)
  assert.match(read('app/assets/styles/open-api.css'), /--oa-signal/)
})

test('关闭开放 API 时仍展示凭证管理与历史读取说明', () => {
  assert.match(manager, /status\.enabled \? t\('openApi\.keys\.enabled'\)/)
  assert.match(manager, /status\.enabled \? t\('openApi\.keys\.enabledHint'\)/)
  assert.match(manager, /t\('openApi\.keys\.disabledHint'\)/)
  assert.match(manager, /target="_blank" rel="noopener"/)
  assert.match(manager, /OpenAPI 3\.1/)
})
