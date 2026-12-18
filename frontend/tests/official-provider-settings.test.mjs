import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { ref, reactive, computed, watch } from 'vue'
import { readUseApiSources } from './helpers/use-api-sources.mjs'
import { readSettingsSources } from './helpers/settings-page-sources.mjs'

const frontendRoot = new URL('..', import.meta.url)
const settingsPage = readSettingsSources(frontendRoot)
const useApi = readUseApiSources(new URL('..', import.meta.url))

// 拆分后配置逻辑落在 composable 里：读取源码、剥离 import、解除 export，交由 VM 组合执行。
function composableBody(path) {
  return readFileSync(new URL(path, frontendRoot), 'utf8')
    .replace(/^import [^\n]*$/gm, '')
    .replace(/^export const /gm, 'const ')
    .replace(/^export function /gm, 'function ')
}

function providerPresetBlock(serviceType) {
  const presetsStart = settingsPage.indexOf('const providerPresets = {')
  assert.notEqual(presetsStart, -1, 'missing providerPresets')
  const marker = `  ${serviceType}: {`
  const start = settingsPage.indexOf(marker, presetsStart)
  assert.notEqual(start, -1, `missing ${serviceType} provider presets`)
  const end = settingsPage.indexOf('\n  },', start)
  assert.notEqual(end, -1, `unterminated ${serviceType} provider presets`)
  return settingsPage.slice(start, end)
}

test('settings page exposes official provider templates only', () => {
  assert.doesNotMatch(settingsPage, /openrouter/i)
  assert.doesNotMatch(settingsPage, /vendorPreset/i)
  assert.doesNotMatch(settingsPage, /applyVendorPreset/i)
  assert.doesNotMatch(settingsPage, /\/vendor-preset/)
  assert.doesNotMatch(useApi, /applyVendorPreset/i)
  assert.doesNotMatch(useApi, /openrouter/i)
  assert.doesNotMatch(useApi, /vendorPreset/i)
  assert.doesNotMatch(useApi, /\/vendor-preset/)

  // 官方厂商模板：Gemini / OpenAI / 火山 / MiniMax / 百炼 DashScope / 百炼 Token Plan / Model Router 网关
  assert.match(settingsPage, /const providers = \['gemini', 'openai', 'volcengine', 'minimax', 'dashscope', 'token-plan', 'model-router'\]/)
  assert.match(settingsPage, /https:\/\/generativelanguage\.googleapis\.com/)
  assert.match(settingsPage, /https:\/\/api\.openai\.com/)
  assert.match(settingsPage, /https:\/\/ark\.cn-beijing\.volces\.com/)
  assert.match(settingsPage, /https:\/\/dashscope\.aliyuncs\.com\/api\/v1/)
  assert.match(settingsPage, /https:\/\/token-plan\.cn-beijing\.maas\.aliyuncs\.com/)
  assert.match(settingsPage, /https:\/\/model-router\.edu-aliyun\.com/)
  assert.doesNotMatch(settingsPage, /https:\/\/api\.vidu\.com/)
  // 内置厂商快捷配置（含历史专属工作空间网关）已移除，网关由用户在配置中自行填写
  assert.doesNotMatch(settingsPage, /快捷配置/)
  assert.doesNotMatch(settingsPage, /applyQuickConfig/)
  assert.doesNotMatch(settingsPage, /ws-q0bib4vlqsc95zp1/)
})

test('settings page offers official default model IDs', () => {
  assert.match(settingsPage, /gemini-3\.1-pro-preview/)
  assert.match(settingsPage, /gemini-3\.5-flash/)
  assert.match(settingsPage, /gemini-3-flash-preview/)
  assert.match(settingsPage, /gpt-5\.6-terra/)
  assert.match(settingsPage, /deepseek-v4-pro/)
  assert.match(settingsPage, /gemini-3-pro-image/)
  assert.match(settingsPage, /gemini-3\.1-flash-image/)
  assert.match(settingsPage, /gpt-image-2/)
  assert.match(settingsPage, /doubao-seedance-2-0-260128/)
  assert.match(settingsPage, /doubao-seedance-2-0-fast-260128/)
  assert.match(settingsPage, /doubao-seedance-2-0-mini-260615/)
  // 百炼 Wan 系列（后续迭代新增）
  assert.match(settingsPage, /wan2\.6-image/)
  assert.match(settingsPage, /wan2\.7-t2v/)
  assert.match(settingsPage, /wan2\.7-i2v/)
  // 百炼文本官方模板（OpenAI 兼容模式）推荐模型
  assert.match(settingsPage, /qwen3\.8-flash/)
  assert.match(settingsPage, /qwen3\.8-max/)
  assert.match(settingsPage, /deepseek-v4-flash/)
  assert.match(settingsPage, /compatible-mode\/v1/)
  assert.doesNotMatch(settingsPage, /gpt-5\.4/)
  assert.doesNotMatch(settingsPage, /doubao-seed-1-6/)
  assert.doesNotMatch(settingsPage, /wan2\.6-t2i/)
  assert.doesNotMatch(settingsPage, /wan2\.6-i2v-flash/)
  assert.doesNotMatch(settingsPage, /viduq3-turbo/)
  assert.doesNotMatch(settingsPage, /viduq3-pro/)
  assert.doesNotMatch(settingsPage, /gemini-2\.5-flash/)
  assert.doesNotMatch(settingsPage, /gpt-4\.1-mini/)
  assert.doesNotMatch(settingsPage, /gpt-image-1/)
  assert.doesNotMatch(settingsPage, /gemini-3-pro-image-preview/)
  assert.doesNotMatch(settingsPage, /gemini-3\.1-flash-image-preview/)
  assert.doesNotMatch(settingsPage, /doubao-seedream/)
  assert.doesNotMatch(settingsPage, /speech-2\.8-hd/)
})

test('Model Router 网关模板：三类齐全 + Base URL 只填站点根 + 模型带 symbol/ 前缀', () => {
  // 实测踩过的两个坑：把文档里的 /v1/responses 粘进 Base URL（拼成双前缀 404）、模型不带 qwen/ 前缀（400 invalid model format）
  for (const type of ['text', 'image', 'video']) {
    const block = providerPresetBlock(type)
    assert.match(block, /'model-router': \{[\s\S]*?baseUrl: 'https:\/\/model-router\.edu-aliyun\.com'/)
    assert.match(block, /hint: `?\$?\{?MODEL_ROUTER_HINT/)
  }
  assert.match(settingsPage, /const MODEL_ROUTER_HINT = 'Base URL 只填站点根/)
  assert.match(settingsPage, /模型标识必须带 symbol\/ 前缀/)
  assert.match(settingsPage, /const providers = \[[^\]]*'model-router'\]/)
  // 前缀写进模板模型列表，用户照抄即可用
  assert.match(providerPresetBlock('text'), /'qwen\/qwen3\.8-flash'/)
  assert.match(providerPresetBlock('image'), /'qwen\/wan2\.7-image'/)
  assert.match(providerPresetBlock('video'), /'qwen\/wan3\.0-video'/)
  assert.match(providerPresetBlock('video'), /'qwen\/happyhorse-1\.1-i2v'/)
  // 视频模板额外说明 t2v/i2v/r2v 素材要求互斥（选模阶段会自动换兼容模型）
  assert.match(providerPresetBlock('video'), /t2v\/i2v\/r2v 三种模式的素材要求互斥/)
})

test('百炼 Token Plan 模板：文本/图片/视频三类齐全 + 文本走 compatible-mode、图片/视频走站点根', () => {
  for (const type of ['text', 'image', 'video']) {
    const block = providerPresetBlock(type)
    assert.match(block, /'token-plan': \{/)
    assert.match(block, /hint: `?\$?\{?TOKEN_PLAN_HINT/)
  }
  // 个人版图片回归（2026-12 实测）：同步多模态端点可用，异步 text2image 回 InvalidParameter；模板必须提供 token-plan 图片预设
  assert.match(providerPresetBlock('image'), /'token-plan': \{/)
  assert.match(providerPresetBlock('image'), /图片走同步多模态端点（套餐不支持异步 text2image）/)
  // 套餐站点根：文本模板带 /compatible-mode/v1，图片/视频只到站点根（后端补 /api/v1）
  assert.match(providerPresetBlock('text'), /baseUrl: 'https:\/\/token-plan\.cn-beijing\.maas\.aliyuncs\.com\/compatible-mode\/v1'/)
  assert.match(providerPresetBlock('image'), /baseUrl: 'https:\/\/token-plan\.cn-beijing\.maas\.aliyuncs\.com'/)
  assert.match(providerPresetBlock('video'), /baseUrl: 'https:\/\/token-plan\.cn-beijing\.maas\.aliyuncs\.com'/)
  // 套餐 Key 与按量付费 Key / Base URL 完全隔离，混用最常见，提示里必须说清
  assert.match(settingsPage, /const TOKEN_PLAN_HINT = 'Token Plan 套餐 Key 以 sk-sp- 开头/)
  assert.match(settingsPage, /与按量付费的 sk- Key \/ dashscope\.aliyuncs\.com 混用会 401\/403/)
  assert.match(settingsPage, /个人版已开放图片（同步多模态端点）与视频（happywan 单次最长 45 秒）/)
  assert.match(settingsPage, /const providers = \[[^\]]*'token-plan', 'model-router'\]/)
  // 服务商下拉按服务类型过滤，镜像后端 officialProviders 白名单（图片已含 token-plan）
  assert.match(settingsPage, /const providersByType = \{/)
  assert.match(settingsPage, /image: \['gemini', 'openai', 'volcengine', 'dashscope', 'token-plan', 'model-router'\]/)
  assert.match(settingsPage, /const providerSelectOptions = computed\(\(\) => \(providersByType\[cfgServiceType\.value\] \|\| providers\)/)
  // 套餐内推荐模型：文本 qwen3.8-flash、图片 wan2.7-image 系 + qwen-image-3.0-pro、视频 happywan 首位 + wan3.0-video + happyhorse 三模式
  assert.match(providerPresetBlock('text'), /'qwen3\.8-flash'/)
  assert.match(providerPresetBlock('image'), /'wan2\.7-image'/)
  assert.match(providerPresetBlock('image'), /'wan2\.7-image-pro'/)
  assert.match(providerPresetBlock('image'), /'qwen-image-3\.0-pro'/)
  assert.match(providerPresetBlock('video'), /models: \['happywan', 'wan3\.0-video'/)
  assert.match(providerPresetBlock('video'), /'happyhorse-1\.1-t2v'/)
  assert.match(providerPresetBlock('video'), /'happyhorse-1\.1-i2v'/)
  assert.match(providerPresetBlock('video'), /'happyhorse-1\.1-r2v'/)
  // 套餐未收录的模型（wan2.7-t2v / wan2.7-i2v）回 404 Model not exist；happywan 单次 2-45 秒、分镜时长按能力钳制
  assert.match(settingsPage, /const TOKEN_PLAN_MODEL_HINT = ' 套餐未收录的模型会回 404 Model not exist/)
  assert.match(settingsPage, /happywan 为全能参考模型（文生\/图生\/参考生视频统一），单次生成 2-45 秒，分镜生成时长会按模型能力自动钳制/)
  assert.match(providerPresetBlock('video'), /\$\{TOKEN_PLAN_HINT\}\$\{TOKEN_PLAN_MODEL_HINT\}/)
})

test('服务商下拉与模板按服务类型过滤：图片侧可选百炼 Token Plan（图片回归）', () => {
  // 下拉必须是按类型的：图片白名单已含 token-plan（同步多模态端点），minimax 只有视频仍须排除
  const image = mountConfigLogic({ type: 'image' })
  const imageProviders = image.providerSelectOptions.value.map(o => o.value)
  assert.ok(imageProviders.includes('token-plan'), '图片下拉应出现 token-plan（个人版图片已开放）')
  assert.ok(!imageProviders.includes('minimax'), '图片下拉不应出现只有视频的 minimax')
  // 过滤不能误伤：白名单内的 volcengine 虽无图片模板，仍须可选
  assert.ok(imageProviders.includes('dashscope') && imageProviders.includes('volcengine'))
  assert.ok(image.presetsByType('image').some(p => p.provider === 'token-plan'))

  const video = mountConfigLogic({ type: 'video' })
  const videoProviders = video.providerSelectOptions.value.map(o => o.value)
  assert.ok(videoProviders.includes('token-plan') && videoProviders.includes('minimax'))
  assert.ok(video.presetsByType('video').some(p => p.provider === 'token-plan'))

  const text = mountConfigLogic({ type: 'text' })
  assert.ok(text.providerSelectOptions.value.map(o => o.value).includes('token-plan'))
  assert.ok(text.presetsByType('text').some(p => p.provider === 'token-plan'))
})

test('text and tts service configs expose the connection test button', () => {
  // U3：配音配置也开放连通测试（probe 直达编辑页，后端 ai-config-probe 支持 tts 路径）
  assert.match(settingsPage, /v-if="st\.type === 'text' \|\| st\.type === 'tts'" class="btn btn-ghost btn-sm" @click="testExistingCfg\(c\)">\{\{ st\.type === 'tts' \? '试听' : '连通' \}\}</)
})

test('settings page only offers official provider presets', () => {
  // 文本：Gemini / OpenAI / 百炼官方模板，无 minimax
  assert.doesNotMatch(providerPresetBlock('text'), /minimax/i)
  assert.match(providerPresetBlock('text'), /dashscope/)
  // 百炼文本模板提示用户替换 workspace ID 与区域
  assert.match(providerPresetBlock('text'), /workspace ID/)
  assert.match(providerPresetBlock('text'), /区域/)
  // 图片：Gemini / OpenAI / 百炼，无 vidu
  assert.doesNotMatch(providerPresetBlock('image'), /vidu/i)
  assert.match(providerPresetBlock('image'), /dashscope/)
  // 视频：火山 / MiniMax / 百炼
  assert.match(providerPresetBlock('video'), /volcengine/)
  assert.match(providerPresetBlock('video'), /dashscope/)
  assert.doesNotMatch(providerPresetBlock('video'), /vidu/)
  assert.doesNotMatch(settingsPage, /audio:\s*\{/)
})

function mountConfigLogic({ type = 'text', id = 'new', configs = [], api = {}, query = {} } = {}) {
  const route = reactive({ name: 'ai-config-editor', path: `/settings/ai/${type}/${id}`, params: { serviceType: type, configId: id }, query })
  const navigations = [], writes = [], messages = []
  const icons = Object.fromEntries('Plus Pencil Trash2 Loader2 Cpu Palette Star Power AlertTriangle TimerReset Eye EyeOff Copy ArrowLeft FileText Image Video AudioLines'.split(' ').map(name => [name, name]))
  // 配置逻辑拆分进 useAiConfigs + useConfigEditor：VM 内按门面顺序组合，再暴露测试所需字段。
  const body = `
    ${composableBody('app/composables/settings/useAiConfigs.js')}
    ${composableBody('app/composables/settings/useConfigEditor.js')}
    const __cfgApi = useAiConfigs()
    const s = { ...__cfgApi, ...useConfigEditor(__cfgApi) }
    return {
      cfgForm: s.cfgForm, cfgEditId: s.cfgEditId, cfgReady: s.cfgReady, cfgLoadError: s.cfgLoadError,
      cfgDirty: s.cfgDirty, cfgSaving: s.cfgSaving, cfgs: s.cfgs, cfgApiKeyMasked: s.cfgApiKeyMasked,
      hasConfiguredKey: s.hasConfiguredKey, canManageCfg: s.canManageCfg, cfgCanManage: s.cfgCanManage,
      cfgTesting: s.cfgTesting, cfgTestResult: s.cfgTestResult, serviceTab: s.serviceTab,
      activeServiceTypes: s.activeServiceTypes, loadCfgEditor: s.loadCfgEditor, saveCfg: s.saveCfg,
      startAddCfg: s.startAddCfg, startEditCfg: s.startEditCfg, backToConfigs: s.backToConfigs,
      confirmLeaveCfg: s.confirmLeaveCfg, testDraftCfg: s.testDraftCfg,
      selectServiceTab: s.selectServiceTab, isDefaultModel: s.isDefaultModel,
      providerSelectOptions: s.providerSelectOptions, presetsByType: s.presetsByType,
    }
  `
  const state = runInNewContext(`(() => { ${body} })()`, {
    ...icons, ref, reactive, computed, watch,
    definePageMeta() {}, onMounted() {}, onBeforeUnmount() {}, onBeforeRouteLeave() {}, onBeforeRouteUpdate() {},
    useRoute: () => route,
    useRouter: () => ({ replace: async target => { navigations.push(target); route.query = target.query } }),
    navigateTo: async target => { navigations.push(target) },
    useAuth: () => ({ isAdmin: ref(false) }),
    useAiSwitch: () => ({ aiCallEnabled: ref(true) }),
    useWatchdogSwitch: () => ({ watchdogs: {}, watchdogItems: [] }),
    document: { getElementById: () => null },
    toast: Object.fromEntries(['warning', 'error', 'success'].map(key => [key, message => messages.push(message)])),
    window: { confirm: () => false },
    aiConfigAPI: {
      list: async () => configs,
      create: async payload => writes.push({ kind: 'create', payload }),
      update: async (id, payload) => writes.push({ kind: 'update', id, payload }),
      ...api,
    },
  })
  return { ...state, route, navigations, writes, messages }
}

const savedConfig = { id: 42, service_type: 'image', name: '已有图片服务', provider: 'openai', api_key_masked: 'sk-l****cdef', has_api_key: true, can_manage: true, base_url: 'https://example.invalid', model: ['model-a', 'model-b'], priority: 7, temperature: null }

test('三类 Tab 只显示当前类型，选择保存在 URL，新增编辑使用独立路由', async () => {
  const s = mountConfigLogic({ query: { service: 'image' } })
  assert.equal(s.serviceTab.value, 'image')
  assert.equal(s.activeServiceTypes.value.length, 1)
  await s.selectServiceTab('video')
  assert.equal(s.activeServiceTypes.value[0].type, 'video')
  await s.startAddCfg('video')
  await s.startEditCfg(savedConfig)
  assert.deepEqual(s.navigations.slice(-2), ['/settings/ai/video/new', '/settings/ai/image/42'])
  s.route.query.service = 'invalid'
  assert.equal(s.serviceTab.value, 'text')
  assert.match(settingsPage, /role="tablist"[\s\S]*?role="tab"/)
  assert.match(settingsPage, /@keydown="onServiceTabKeydown/)
  assert.doesNotMatch(settingsPage, /cfgDialog/)
  const nuxt = readFileSync(new URL('../nuxt.config.ts', import.meta.url), 'utf8')
  assert.match(nuxt, /name: 'ai-config-editor',[\s\S]*?path: '\/settings\/ai\/:serviceType\/:configId'/)
})

test('三类新增均初始化模板，保存后返回所属 Tab 且不会意外更新', async () => {
  for (const type of ['text', 'image', 'video']) {
    const s = mountConfigLogic({ type })
    await s.loadCfgEditor()
    assert.equal(s.cfgReady.value, true)
    assert.equal(s.cfgDirty.value, false)
    assert.equal(s.cfgForm.service_type, type)
    assert.ok(s.cfgForm.modelStr)
    s.cfgForm.name = '新增测试配置'
    await s.saveCfg()
    assert.equal(s.writes.length, 1)
    assert.equal(s.writes[0].kind, 'create')
    assert.equal(s.writes[0].payload.service_type, type)
    assert.equal(s.navigations.at(-1).query.service, type)
    assert.equal(s.cfgDirty.value, false)
  }
})

test('编辑不回读密钥，只展示掩码；留空保存不提交 api_key', async () => {
  const s = mountConfigLogic({ type: 'image', id: '42', configs: [savedConfig] })
  await s.loadCfgEditor()
  assert.equal(s.cfgForm.api_key, '')
  assert.equal(s.cfgApiKeyMasked.value, savedConfig.api_key_masked)
  assert.equal(s.cfgForm.modelStr, 'model-a, model-b')
  assert.equal(s.cfgForm.priority, 7)
  assert.equal(s.cfgDirty.value, false)
  s.cfgForm.name = '修改后的名称'
  assert.equal(s.confirmLeaveCfg({ path: '/settings' }, s.route), false)
  await s.saveCfg()
  assert.equal(s.writes[0].kind, 'update')
  assert.equal(s.writes[0].id, 42)
  assert.equal(s.writes[0].payload.name, '修改后的名称')
  assert.equal('api_key' in s.writes[0].payload, false)
  assert.equal(s.writes[0].payload.model.join(','), 'model-a,model-b')
  assert.equal(s.navigations.at(-1).query.service, 'image')
  assert.equal(s.confirmLeaveCfg({ path: '/settings' }, s.route), true)
})

test('只有输入新密钥时才提交 api_key，保存成功后清空草稿', async () => {
  const s = mountConfigLogic({ type: 'image', id: '42', configs: [savedConfig] })
  await s.loadCfgEditor()
  s.cfgForm.api_key = '  new-secret  '
  await s.saveCfg()
  assert.equal(s.writes[0].payload.api_key, 'new-secret')
  assert.equal(s.cfgForm.api_key, '')
  assert.equal(s.cfgDirty.value, false)
})

test('member 配置禁止进入编辑表单，密钥状态与只读权限按元数据判断', async () => {
  const member = { ...savedConfig, can_manage: false, api_key_masked: undefined }
  const s = mountConfigLogic({ type: 'image', id: '42', configs: [member] })
  assert.equal(s.hasConfiguredKey(member), true)
  assert.equal(s.canManageCfg(member), false)
  await s.loadCfgEditor()
  assert.equal(s.cfgReady.value, false)
  assert.match(s.cfgLoadError.value, /owner 或 admin/)
  await s.saveCfg()
  assert.equal(s.writes.length, 0)
})

test('失效地址、无权配置和加载失败不渲染可保存的空表单', async () => {
  for (const options of [
    { type: 'audio' }, { id: 'bad' }, { id: '404' },
    { type: 'video', id: '42', configs: [savedConfig] },
    { id: '42', api: { list: async () => { throw new Error('网络不可用') } } },
  ]) {
    const s = mountConfigLogic(options)
    await s.loadCfgEditor()
    assert.equal(s.cfgReady.value, false)
    assert.ok(s.cfgLoadError.value)
    await s.saveCfg()
    assert.equal(s.writes.length, 0)
  }
})

test('重复保存被拦截，失败保留草稿，不跳回列表', async () => {
  let rejectSave, requests = 0
  const s = mountConfigLogic({ api: { create: () => { requests++; return new Promise((_, reject) => { rejectSave = reject }) } } })
  await s.loadCfgEditor()
  s.cfgForm.name = '未保存的草稿'
  const saving = s.saveCfg()
  assert.equal(s.cfgSaving.value, true)
  await s.saveCfg()
  assert.equal(requests, 1)
  assert.equal(s.confirmLeaveCfg({ path: '/settings' }, s.route), false)
  rejectSave(new Error('保存失败'))
  await saving
  assert.equal(s.cfgSaving.value, false)
  assert.equal(s.cfgDirty.value, true)
  assert.equal(s.cfgForm.name, '未保存的草稿')
  assert.equal(s.navigations.length, 0)
})

test('修改表单使旧测试响应失效，不显示旧配置的测试结果', async () => {
  let resolveTest
  const s = mountConfigLogic({ api: { test: () => new Promise(resolve => { resolveTest = resolve }) } })
  await s.loadCfgEditor()
  const testing = s.testDraftCfg()
  assert.equal(s.cfgTesting.value, true)
  s.cfgForm.base_url = 'https://changed.invalid'
  resolveTest({ reachable: true })
  await testing
  assert.equal(s.cfgTestResult.value, null)
  assert.equal(s.cfgTesting.value, false)
})

test('连通测试入口只消费一次指令，刷新不会重复调用', async () => {
  let tests = 0, payload
  const s = mountConfigLogic({ type: 'image', id: '42', configs: [savedConfig], query: { probe: '1' }, api: { test: async body => { tests++; payload = body; return { reachable: true } } } })
  await s.loadCfgEditor()
  assert.equal(tests, 1)
  assert.equal(payload.config_id, 42)
  assert.equal('api_key' in payload, false)
  assert.equal(s.route.query.probe, undefined)
  s.cfgForm.api_key = 'draft-secret'
  await s.testDraftCfg()
  assert.equal(tests, 2)
  assert.equal(payload.api_key, 'draft-secret')
  assert.equal(payload.config_id, 42)
  await s.loadCfgEditor()
  assert.equal(tests, 2)
})
