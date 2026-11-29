import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  aiConfigBrief,
  maskApiKey,
  sanitizeAiConfig,
  sanitizeAiConfigMetadata,
} from '../src/services/ai-config-redaction.ts'
import {
  aiConfigRowMatchesScope,
  canManageAiConfig,
} from '../src/services/ai-config-scope-rules.ts'
import { readAiConfigRouteSources } from './helpers/aiconfig-route-sources.mjs'

const root = new URL('..', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

const row = {
  id: 11,
  userId: 7,
  workspaceId: 70,
  serviceType: 'text',
  provider: 'openai',
  name: '团队文本',
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'sk-live-1234567890abcdef',
  model: '["gpt-test"]',
  isActive: true,
}

test('U8 AI 配置响应只回掩码，member 元数据进一步隐藏 Base URL 与创建者', () => {
  const safe = sanitizeAiConfig(row)
  assert.equal(safe.api_key_masked, 'sk-l****cdef')
  assert.equal(safe.has_api_key, true)
  assert.equal('apiKey' in safe, false)
  assert.equal('api_key' in safe, false)
  assert.doesNotMatch(JSON.stringify(safe), /sk-live-1234567890abcdef/)
  assert.equal(maskApiKey('short'), '****')
  assert.equal(maskApiKey(''), '')

  const metadata = sanitizeAiConfigMetadata(row)
  assert.equal(metadata.id, 11)
  assert.equal(metadata.service_type, 'text')
  assert.equal(metadata.has_api_key, true)
  assert.equal('base_url' in metadata, false)
  assert.equal('user_id' in metadata, false)
  assert.equal('api_key_masked' in metadata, false)
  assert.doesNotMatch(JSON.stringify(metadata), /sk-live|api\.example/)

  const brief = aiConfigBrief(row)
  assert.equal(brief.base_url, row.baseUrl)
  assert.equal(brief.api_key_masked, 'sk-l****cdef')
  assert.equal('api_key' in brief, false)
})

test('U8 个人配置兼容历史 NULL，团队配置严格共享且 member 不可管理', () => {
  const previous = process.env.WORKSPACES_ENABLED
  try {
    process.env.WORKSPACES_ENABLED = 'true'
    const personal = { userId: 7, workspaceId: 70, workspaceType: 'personal', role: 'owner' }
    assert.equal(aiConfigRowMatchesScope({ userId: 7, workspaceId: null }, personal), true)
    assert.equal(aiConfigRowMatchesScope({ userId: 7, workspaceId: 70 }, personal), true)
    assert.equal(aiConfigRowMatchesScope({ userId: 7, workspaceId: 71 }, personal), false)
    assert.equal(aiConfigRowMatchesScope({ userId: 8, workspaceId: 70 }, personal), false)

    const member = { userId: 9, workspaceId: 80, workspaceType: 'team', role: 'member' }
    assert.equal(aiConfigRowMatchesScope({ userId: 7, workspaceId: 80 }, member), true)
    assert.equal(aiConfigRowMatchesScope({ userId: 7, workspaceId: 81 }, member), false)
    assert.equal(aiConfigRowMatchesScope({ userId: 9, workspaceId: null }, member), false)
    assert.equal(canManageAiConfig(member), false)
    assert.equal(canManageAiConfig({ ...member, role: 'admin' }), true)
    assert.equal(canManageAiConfig({ ...member, role: 'owner' }), true)

    delete process.env.WORKSPACES_ENABLED
    const legacy = { userId: 7, workspaceId: null, workspaceType: null, role: null }
    assert.equal(aiConfigRowMatchesScope({ userId: 7, workspaceId: 999 }, legacy), true)
    assert.equal(aiConfigRowMatchesScope({ userId: 8, workspaceId: 999 }, legacy), false)
    assert.equal(canManageAiConfig(legacy), true)
  } finally {
    if (previous === undefined) delete process.env.WORKSPACES_ENABLED
    else process.env.WORKSPACES_ENABLED = previous
  }
})

test('U8 AI 配置查询将成员、服务类型、厂商、启用状态与工作室条件下推 SQL', () => {
  const scope = read('src/services/ai-config-scope.ts')
  assert.match(scope, /eq\(schema\.workspaceMemberships\.status, 'active'\)/)
  assert.match(scope, /eq\(schema\.workspaces\.status, 'active'\)/)
  assert.match(scope, /if \(scope\.workspaceType === 'team'\)/)
  assert.match(scope, /eq\(schema\.aiServiceConfigs\.workspaceId, scope\.workspaceId\)/)
  assert.match(scope, /isNull\(schema\.aiServiceConfigs\.workspaceId\)/)
  assert.match(scope, /export \{ aiConfigRowMatchesScope, canManageAiConfig \} from '\.\/ai-config-scope-rules\.js'/)
  const rules = read('src/services/ai-config-scope-rules.ts')
  assert.match(rules, /return scope\.role != null && isWorkspaceManager\(scope\.role\)/)

  const ai = read('src/services/ai.ts')
  assert.match(ai, /eq\(schema\.aiServiceConfigs\.serviceType, serviceType\)/)
  assert.match(ai, /eq\(schema\.aiServiceConfigs\.isActive, true\)/)
  assert.match(ai, /conds\.push\(aiConfigScopeCondition\(scope\)\)/)
  assert.match(ai, /inArray\(schema\.aiServiceConfigs\.provider, \[\.\.\.providers\]\)/)
  assert.match(ai, /aiConfigRowMatchesScope\(row, scope\)/)
})

test('U8 AI 配置路由成员只读、密钥只写，空 PUT 保留原密钥', () => {
  const route = readAiConfigRouteSources(root)
  assert.match(route, /serializeAiConfig\(row, canManageAiConfig\(scope\)\)/)
  assert.match(route, /can_manage: canManage/)
  assert.match(route, /can_manage: true/)
  assert.match(route, /return \{ \.\.\.withParsedFields\(row, !canManage\), can_manage: canManage \}/)
  assert.match(route, /if \(!canManageAiConfig\(scope\)\) return configForbidden\(c\)/)
  assert.match(route, /if \(!canManageAiConfig\(access\.scope\)\) return configForbidden\(c\)/)
  assert.match(route, /const nextApiKey = typeof body\.api_key === 'string' \? body\.api_key\.trim\(\) : ''/)
  assert.match(route, /if \(nextApiKey\) updates\.apiKey = nextApiKey/)
  assert.doesNotMatch(route, /updates\.apiKey = body\.api_key/)
  assert.match(route, /const configId = Number\(body\.config_id\)/)
  assert.match(route, /body\.api_key\.trim\(\) \? body\.api_key\.trim\(\) : saved\?\.apiKey/)
})

test('U8 文本、TTS、翻译、重制与审核修正调用链保留工作室边界', () => {
  const aiTest = read('src/services/ai-test.ts')
  assert.match(aiTest, /getConfigById\(configId, userId, workspaceId\)/)
  assert.match(aiTest, /generateConfigTest\(type, config, GENERATE_TEST_PROMPTS\[type\], userId, workspaceId\)/)
  assert.match(aiTest, /workspaceId: workspaceId \?\? undefined, configId/)

  const tts = read('src/services/tts-generation.ts')
  assert.match(tts, /resolveWorkspaceAttribution\(\{ dramaId, userId: user\.id, workspaceId: user\.workspaceId \}\)/)
  assert.match(tts, /getActiveConfig\('tts', user\.id, attribution\.workspaceId\)/)

  const moderation = read('src/services/moderation-fix.ts')
  assert.match(moderation, /getModel\(undefined, undefined, undefined, userId \?\? null, workspaceId\)/)
  assert.match(moderation, /workspaceId: record\.workspaceId \?\? null/)

  const translate = read('src/services/translate-runner.ts')
  assert.match(translate, /getConfigById\(configId, scope\.userId, scope\.workspaceId\)/)
  assert.match(translate, /getActiveConfig\('text', scope\.userId, scope\.workspaceId\)/)
  assert.match(translate, /type: 'translate', userId: scope\.userId, workspaceId: scope\.workspaceId/)

  const remake = read('src/services/remake-start.ts')
  assert.match(remake, /getConfigById\(requestedConfigId, scope\.userId, scope\.workspaceId\)/)
  assert.match(remake, /getActiveConfig\('video', scope\.userId, scope\.workspaceId\)/)
  const remakeRunner = read('src/services/remake-runner.ts')
  assert.match(remakeRunner, /userId, workspaceId: task\.workspaceId \?\? undefined, noBalance: true/)
})

test('U8 在途恢复按任务工作室与落库 configId 续跑，不重新校验成员或总开关', () => {
  const ai = read('src/services/ai.ts')
  const resume = ai.slice(ai.indexOf('export async function getResumeConfig'), ai.indexOf('export async function getTextConfig'))
  assert.match(resume, /resolveAiConfigResumeScope\(\{ userId, workspaceId \}\)/)
  assert.match(resume, /loadActiveConfig\(serviceType, scope, true\)/)
  assert.doesNotMatch(resume, /assertAiCallEnabled/)

  const selfheal = read('src/services/generation-selfheal.ts')
  const resolve = selfheal.slice(selfheal.indexOf('export async function resolveResumeConfig'))
  assert.match(resolve, /eq\(schema\.aiServiceConfigs\.id, configId\)/)
  assert.match(resolve, /eq\(schema\.aiServiceConfigs\.serviceType, type\)/)
  assert.match(resolve, /aiConfigScopeCondition\(scope\)/)
  assert.match(resolve, /return getResumeConfig\(type, userId, workspaceId\)/)
  assert.match(selfheal, /getResumeConfig\(record\.type as TaskType, record\.userId \?\? undefined, record\.workspaceId\)/)

  const recovery = read('src/services/generation-recovery.ts')
  assert.match(recovery, /resolveResumeConfig\(type, record\.provider, record\.userId, record\.workspaceId, testParams\.configId\)/)
  assert.match(recovery, /resolveResumeConfig\(type, record\.provider, record\.userId, record\.workspaceId, params\.configId\)/)
  assert.match(recovery, /resolveResumeConfig\(type, record\.provider, record\.userId, record\.workspaceId\)/)

  const nonmedia = read('src/services/nonmedia-task.ts')
  assert.match(nonmedia, /resolveWorkspaceAttribution\(\{ workspaceId: task\.workspaceId, userId \}\)/)
  assert.match(nonmedia, /attribution\.workspaceType === 'team' && config\.workspaceId !== attribution\.workspaceId/)
})

test('U8 开放 API 的 Key、主体、预检与幂等作业固定在同一工作室', () => {
  const auth = read('src/middleware/open-api-auth.ts')
  assert.match(auth, /key\.workspaceId == null/)
  assert.match(auth, /getWorkspaceContext\(user\.id, key\.workspaceId\)/)
  assert.match(auth, /workspaceId,\s*workspaceType,/)

  const precheck = read('src/services/open-api-precheck.ts')
  assert.match(precheck, /resolveWorkspaceAttribution\(\{ userId: principal\.userId, workspaceId: principal\.workspaceId \}\)/)
  assert.match(precheck, /getActiveConfig\(kind, principal\.userId, attribution\.workspaceId\)/)

  const keys = read('src/services/open-api-keys.ts')
  assert.match(keys, /apiKeyScopeCondition\(userId, workspaceId, workspaceType\)/)
  assert.match(keys, /workspaceId: workspacesEnabled\(\) \? workspaceId \?\? null : null/)
  const callbacks = read('src/services/open-api-callbacks.ts')
  assert.match(callbacks, /jobScopeCondition\(workspaceId, workspaceType\)/)
})
