/*
 * settings.vue「AI 服务配置」列表逻辑 composable（拆分超限文件）。
 * 持有配置列表、服务类型/图标/元信息、服务商模板数据、默认模型、启停/删除与服务 Tab 导航。
 * 通过 useSettingsPage 门面共享给配置编辑器与生成测试逻辑（cfgs / serviceMeta 等被它们复用）。
 */
import { toast } from 'vue-sonner'
import { Cpu, Palette, Star, FileText, Image, Video, AudioLines } from 'lucide-vue-next'
import { aiConfigAPI } from '~/composables/useApi'

// Model Router 按能力分协议（文本 OpenAI Chat 兼容、图片/视频 DashScope 兼容体，均在 /v1 下），
// 实测两个最常踩的坑：把文档里的完整端点当 Base URL、模型标识漏 symbol/ 前缀。
export const MODEL_ROUTER_HINT = 'Base URL 只填站点根，不要把文档里的完整端点粘进来（程序会按类型补 /v1/chat/completions、/v1/images/generations、/v1/videos/generations）；模型标识必须带 symbol/ 前缀（如 qwen/wan3.0-video），且该 Key 需已在控制台「授权管理」勾选过对应模型，否则回 403。'

// 百炼 Token Plan 是坐席订阅套餐（Key 以 sk-sp- 开头），与按量付费的 Key / Base URL 完全隔离；
// 协议族与按量付费一致，只是文本挂 /compatible-mode/v1、图片/视频挂站点根的 /api/v1。
// 个人版已开放图片（同步多模态端点，异步 text2image 不可用）与视频（happywan 单次 2-45 秒）。
export const TOKEN_PLAN_HINT = 'Token Plan 套餐 Key 以 sk-sp- 开头，只能配套餐站点（https://token-plan.cn-beijing.maas.aliyuncs.com），与按量付费的 sk- Key / dashscope.aliyuncs.com 混用会 401/403 或误走按量计费；文本 Base URL 以 /compatible-mode/v1 结尾，图片/视频填站点根即可（程序会补 /api/v1 端点）。个人版已开放图片（同步多模态端点）与视频（happywan 单次最长 45 秒）。'
// 套餐模型清单比按量付费窄：未收录的模型一律回 404 Model not exist。
export const TOKEN_PLAN_MODEL_HINT = ' 套餐未收录的模型会回 404 Model not exist（wan2.7-t2v / wan2.7-i2v 不在套餐内）；happywan 为全能参考模型（文生/图生/参考生视频统一），单次生成 2-45 秒，分镜生成时长会按模型能力自动钳制。'

export const providerPresets = {
  text: {
    gemini: { label: 'Gemini 官方', baseUrl: 'https://generativelanguage.googleapis.com', models: ['gemini-3.1-pro-preview', 'gemini-3.5-flash', 'gemini-3-flash-preview'] },
    openai: { label: 'OpenAI 官方', baseUrl: 'https://api.openai.com', models: ['deepseek-v4-pro', 'gpt-5.6-terra'] },
    dashscope: {
      label: '阿里云百炼（OpenAI 兼容）',
      baseUrl: 'https://ws-chxo3s48ugcpj1h0.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
      models: ['qwen3.8-flash', 'qwen3.8-max', 'deepseek-v4-pro', 'deepseek-v4-flash'],
      hint: 'Base URL 中的 workspace ID（ws-…）与区域（cn-beijing）为示例，保存前请替换为您百炼控制台的实际值。',
    },
    'token-plan': {
      label: '百炼 Token Plan',
      baseUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
      models: ['qwen3.8-flash', 'qwen3.8-max', 'deepseek-v4-pro', 'kimi-k2.6', 'glm-5.3'],
      hint: TOKEN_PLAN_HINT,
    },
    'model-router': {
      label: 'Model Router 网关',
      baseUrl: 'https://model-router.edu-aliyun.com',
      models: ['qwen/qwen3.8-flash', 'qwen/qwen3.8-27b', 'qwen/deepseek-v4-pro'],
      hint: MODEL_ROUTER_HINT,
    },
  },
  image: {
    gemini: { label: 'Gemini 官方', baseUrl: 'https://generativelanguage.googleapis.com', models: ['gemini-3-pro-image', 'gemini-3.1-flash-image'] },
    openai: { label: 'OpenAI 官方', baseUrl: 'https://api.openai.com', models: ['gpt-image-2'] },
    dashscope: { label: '百炼 DashScope', baseUrl: 'https://dashscope.aliyuncs.com/api/v1', models: ['wan2.6-image', 'wan2.7-image', 'wan2.7-image-pro'] },
    'token-plan': {
      label: '百炼 Token Plan',
      baseUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com',
      models: ['wan2.7-image', 'wan2.7-image-pro', 'qwen-image-3.0-pro'],
      hint: `${TOKEN_PLAN_HINT} 图片走同步多模态端点（套餐不支持异步 text2image）；qwen-image-3.0-pro 面积上限 2560x2560。`,
    },
    'model-router': {
      label: 'Model Router 网关',
      baseUrl: 'https://model-router.edu-aliyun.com',
      models: ['qwen/wan2.7-image', 'qwen/wan2.7-image-pro'],
      hint: MODEL_ROUTER_HINT,
    },
  },
  video: {
    volcengine: { label: 'Seedance 2.0 官方', baseUrl: 'https://ark.cn-beijing.volces.com', models: ['doubao-seedance-2-0-fast-260128', 'doubao-seedance-2-0-260128', 'doubao-seedance-2-0-mini-260615'] },
    minimax: { label: 'MiniMax H3 官方', baseUrl: 'https://api.minimaxi.com', models: ['MiniMax-H3'] },
    dashscope: { label: '百炼 DashScope', baseUrl: 'https://dashscope.aliyuncs.com/api/v1', models: ['wan3.0-video', 'wan3.0-video-prime', 'wan2.7-t2v', 'wan2.7-i2v'] },
    'token-plan': {
      label: '百炼 Token Plan',
      baseUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com',
      models: ['happywan', 'wan3.0-video', 'happyhorse-1.1-t2v', 'happyhorse-1.1-i2v', 'happyhorse-1.1-r2v'],
      hint: `${TOKEN_PLAN_HINT}${TOKEN_PLAN_MODEL_HINT} happyhorse t2v/i2v/r2v 三种模式的素材要求互斥，提交前会按任务素材形态自动换成兼容模型。`,
    },
    'model-router': {
      label: 'Model Router 网关',
      baseUrl: 'https://model-router.edu-aliyun.com',
      models: ['qwen/wan3.0-video', 'qwen/wan3.0-video-prime', 'qwen/happyhorse-1.1-t2v', 'qwen/happyhorse-1.1-i2v', 'qwen/happyhorse-1.1-r2v'],
      hint: `${MODEL_ROUTER_HINT} t2v/i2v/r2v 三种模式的素材要求互斥，提交前会按任务素材形态自动换成兼容模型。`,
    },
  },
  // U3 配音：三厂商白名单镜像后端 officialProviders.tts（model-router 无 TTS 不入表）
  tts: {
    dashscope: {
      label: '百炼 DashScope',
      baseUrl: 'https://dashscope.aliyuncs.com/api/v1',
      models: ['qwen-tts', 'qwen-tts-latest', 'cosyvoice-v2'],
      hint: '走同步端点 multimodal-generation/generation，按字符计费；音色 ID（Serena/Cherry 等）在「音色库」维护。',
    },
    openai: {
      label: 'OpenAI 官方',
      baseUrl: 'https://api.openai.com',
      models: ['gpt-4o-mini-tts', 'tts-1'],
      hint: 'POST /v1/audio/speech 直接回音频字节流；音色 ID（alloy/echo 等）在「音色库」维护。',
    },
    'token-plan': {
      label: '百炼 Token Plan',
      baseUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com',
      models: ['qwen-audio-3.0-tts-plus', 'qwen-tts'],
      hint: `${TOKEN_PLAN_HINT} 配音走 {站点根}/api/v1/services/aigc/multimodal-generation/generation；套餐未收录的 TTS 模型会回 404/AccessDenied.Unpurchased，需先在套餐页开通对应模型。`,
    },
  },
}

export function useAiConfigs() {
  const route = useRoute()
  const router = useRouter()

  const cfgs = ref([])
  const cfgListLoading = ref(true)
  const cfgListError = ref('')

  const providers = ['gemini', 'openai', 'volcengine', 'minimax', 'dashscope', 'token-plan', 'model-router']
  // 各服务类型可选服务商：镜像后端 officialProviders 白名单，避免下拉给出后端会 400 拒绝的组合
  // （图片侧没有 minimax：MiniMax 只提供视频；token-plan 个人版图片已开放，走同步多模态端点）
  const providersByType = {
    text: ['gemini', 'openai', 'volcengine', 'dashscope', 'token-plan', 'model-router'],
    image: ['gemini', 'openai', 'volcengine', 'dashscope', 'token-plan', 'model-router'],
    video: ['volcengine', 'minimax', 'dashscope', 'token-plan', 'model-router'],
    tts: ['dashscope', 'openai', 'token-plan'],
  }
  const serviceTypes = [{ type: 'text', label: '文本' }, { type: 'image', label: '图片' }, { type: 'video', label: '视频' }, { type: 'tts', label: '配音' }]
  const serviceIcons = { text: FileText, image: Image, video: Video, tts: AudioLines }
  const serviceMeta = {
    text: { label: '文本', desc: '剧本改写、角色场景提取、分镜拆解等 Agent 文本能力' },
    image: { label: '图片', desc: '角色图、场景图与镜头图等静态图像生成' },
    video: { label: '视频', desc: '镜头视频直出生成，默认 wan 系列' },
    tts: { label: '配音', desc: '台词语音合成（按字符计价），配合音色库与智能字幕使用' },
  }
  const validServiceType = type => serviceTypes.some(st => st.type === type)
  const serviceTab = computed(() => validServiceType(route.query.service) ? route.query.service : 'text')
  const activeServiceTypes = computed(() => serviceTypes.filter(st => st.type === serviceTab.value))
  const cfgCanManage = computed(() => {
    const rows = byType(serviceTab.value)
    return rows.length ? rows.every(c => c.can_manage !== false) : null
  })
  const cfgServiceType = computed(() => validServiceType(route.params.serviceType) ? route.params.serviceType : 'text')
  // 服务商下拉按当前服务类型过滤，与模板 pill（presetsByType）口径保持一致
  const providerSelectOptions = computed(() => (providersByType[cfgServiceType.value] || providers).map(p => ({ label: p, value: p })))

  function selectServiceTab(type) {
    return router.replace({ path: '/settings', query: { ...route.query, service: type } })
  }
  async function onServiceTabKeydown(event, type) {
    const index = serviceTypes.findIndex(st => st.type === type)
    let next
    if (event.key === 'ArrowRight') next = (index + 1) % serviceTypes.length
    else if (event.key === 'ArrowLeft') next = (index + serviceTypes.length - 1) % serviceTypes.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = serviceTypes.length - 1
    else return
    event.preventDefault()
    const nextType = serviceTypes[next].type
    await selectServiceTab(nextType)
    document.getElementById(`service-tab-${nextType}`)?.focus()
  }
  function backToConfigs() {
    return navigateTo({ path: '/settings', query: { service: cfgServiceType.value } })
  }

  function byType(t) { return cfgs.value.filter(c => c.service_type === t) }
  function countActive(t) { return byType(t).filter(c => c.is_active).length }
  function hasConfiguredKey(c) { return c.has_api_key === true || (c.has_api_key == null && !!c.api_key_masked) }
  function canManageCfg(c) { return c.can_manage !== false }
  function copyText(val, okMsg = '已复制') {
    if (!val) return
    navigator.clipboard?.writeText(String(val)).then(() => toast.success(okMsg)).catch(() => toast.error('复制失败，请手动选取'))
  }

  // ===== 默认模型选择 =====
  // 默认解析规则与工作台/后端一致：启用配置中优先级最高者的模型列表首位
  function defaultModelOf(type) {
    const active = cfgs.value.filter(c => c.service_type === type && c.is_active)
    if (!active.length) return null
    const top = [...active].sort((a, b) => (b.priority || 0) - (a.priority || 0))[0]
    const first = Array.isArray(top.model) ? top.model[0] : null
    return first ? { configId: top.id, model: first } : null
  }
  function isDefaultModel(type, c, m) {
    const d = defaultModelOf(type)
    return !!d && d.configId === c.id && d.model === m
  }
  const defaultSaving = ref(false)
  async function setDefaultModel(type, c, m) {
    if (defaultSaving.value || isDefaultModel(type, c, m)) return
    defaultSaving.value = true
    try {
      const models = [m, ...(Array.isArray(c.model) ? c.model : []).filter(x => x !== m)]
      const maxPriority = Math.max(0, ...cfgs.value.filter(x => x.service_type === type).map(x => x.priority || 0))
      const payload = { model: models }
      if ((c.priority || 0) < maxPriority) payload.priority = maxPriority + 1
      if (!c.is_active) payload.is_active = true // 停用配置无法成为默认,选择即启用
      await aiConfigAPI.update(c.id, payload)
      toast.success(`默认${serviceMeta[type].label}模型已切换为 ${m}`)
      await loadCfgs()
    } catch (e) {
      toast.error(e.message)
    } finally {
      defaultSaving.value = false
    }
  }
  async function toggleCfg(c) { await aiConfigAPI.update(c.id, { is_active: !c.is_active }); loadCfgs() }
  async function delCfg(id) { await aiConfigAPI.del(id); toast.success('已删除'); loadCfgs() }
  function startAddCfg(t) { return navigateTo(`/settings/ai/${t}/new`) }
  function startEditCfg(c) { return navigateTo(`/settings/ai/${c.service_type}/${c.id}`) }

  async function loadCfgs() {
    cfgListLoading.value = true
    cfgListError.value = ''
    try { cfgs.value = await aiConfigAPI.list() }
    catch (e) { cfgListError.value = e.message || '配置加载失败'; toast.error(cfgListError.value) }
    finally { cfgListLoading.value = false }
  }

  return {
    route, router, Cpu, Palette, Star,
    cfgs, cfgListLoading, cfgListError,
    providers, providerSelectOptions, serviceTypes, serviceIcons, serviceMeta,
    providerPresets, MODEL_ROUTER_HINT, TOKEN_PLAN_HINT, TOKEN_PLAN_MODEL_HINT, validServiceType,
    serviceTab, activeServiceTypes, cfgServiceType, cfgCanManage,
    selectServiceTab, onServiceTabKeydown, backToConfigs,
    byType, countActive, hasConfiguredKey, canManageCfg, copyText,
    isDefaultModel, setDefaultModel, toggleCfg, delCfg, startAddCfg, startEditCfg,
    loadCfgs,
  }
}
