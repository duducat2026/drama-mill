import { computed, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { toast } from 'vue-sonner'
import { aiConfigAPI, overseasAPI, stylePresetAPI } from '~/composables/useApi'
import type { RemakeConfig, RemakeEstimate, RemakeGenerateInput, RemakeShotConfig, RemakeTask, RemakeTaskChild, StylePresetItem } from '~/api/overseas'
import { DEFAULT_REMAKE_STYLES, LANGUAGE_REGIONS } from '~/utils/languages'
import type { LanguageCode } from '~/utils/languages'
import { overseasErrorMessage } from '~/utils/overseas-error'
import { formatEstimatePrice } from './useEpisodeCostEstimate'
import { useOverseasTaskPolling } from './useOverseasTaskPolling'

function modelsOf(config: any): string[] {
  const raw = config?.model
  if (!raw) return []
  if (Array.isArray(raw)) return raw.filter(Boolean)
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(Boolean) : [parsed].filter(Boolean)
  } catch { return [raw].filter(Boolean) }
}

function cloneConfig(config: RemakeConfig): RemakeConfig {
  return JSON.parse(JSON.stringify(config))
}

function hasVideo(storyboard: any): boolean {
  return !!(storyboard?.video_url || storyboard?.videoUrl)
}

export function useOverseasRemake(opts: {
  epId: Ref<number>
  targetLang: Ref<LanguageCode>
  storyboards: Ref<any[]>
  initialConfig: Ref<RemakeConfig | null>
  defaultAspectRatio?: Ref<string>
  onChanged?: () => void
  onStoryboardsChanged?: () => void
}) {
  const { epId, targetLang, storyboards, initialConfig } = opts
  const { t } = useI18n()
  const config = ref<RemakeConfig | null>(null)
  const savedConfig = ref('')
  const styles = ref<StylePresetItem[]>([])
  const videoConfigs = ref<any[]>([])
  const tasks = ref<RemakeTask[]>([])
  const loadingTasks = ref(false)
  const saving = ref(false)
  const estimating = ref(false)
  const generating = ref(false)
  const extractingId = ref(0)
  const applyingId = ref(0)
  const estimate = ref<RemakeEstimate | null>(null)
  const costConfirmed = ref(false)
  const error = ref('')
  const modelKey = ref('')
  const duration = ref(5)
  const aspectRatio = ref(opts.defaultAspectRatio?.value || '16:9')
  const resolution = ref<'480p' | '720p' | '1080p' | '2K'>('720p')
  let taskSequence = 0
  let styleSequence = 0

  const readyStoryboards = computed(() => storyboards.value.filter(hasVideo))
  const configDirty = computed(() => !!config.value && JSON.stringify(config.value) !== savedConfig.value)
  const region = computed(() => LANGUAGE_REGIONS[targetLang.value])
  const selectedStyle = computed(() => styles.value.find(style => style.value === config.value?.style_value))
  const modelOptions = computed(() => videoConfigs.value.filter(config => config.is_active).flatMap(config =>
    modelsOf(config).map(model => ({ key: `${config.provider}/${model}`, model, configId: config.id, name: config.name || config.provider })),
  ))
  const selectedModel = computed(() => modelOptions.value.find(option => option.key === modelKey.value))
  const activeTask = computed(() => tasks.value.some(task => task.status === 'processing'))
  const shotRows = computed(() => (config.value?.shots || []).map(shot => ({
    shot,
    storyboard: storyboards.value.find(row => row.id === shot.storyboard_id) || null,
  })))
  const generationInput = computed<Omit<RemakeGenerateInput, 'confirmed' | 'estimate'>>(() => ({
    storyboard_ids: config.value?.shots.length ? config.value.shots.map(shot => shot.storyboard_id) : readyStoryboards.value.map(row => row.id),
    config_id: selectedModel.value?.configId,
    model: selectedModel.value?.model,
    duration: duration.value,
    aspect_ratio: aspectRatio.value as RemakeGenerateInput['aspect_ratio'],
    resolution: resolution.value,
  }))

  function report(err: unknown, fallback: string) {
    toast.error(overseasErrorMessage(err, t, fallback))
  }

  function defaultConfig(): RemakeConfig {
    return {
      version: 1,
      target_lang: targetLang.value,
      style_value: DEFAULT_REMAKE_STYLES[targetLang.value],
      remake_mode: 'same_culture',
      localization: { wardrobe: false, hair: false, props: false },
      shots: readyStoryboards.value.map(row => ({
        storyboard_id: row.id,
        reference_mode: 'none',
        frame_source_storyboard_id: null,
        frame_path: null,
        frame_percent: 50,
      })),
    }
  }

  function applyInitial(value: RemakeConfig | null) {
    config.value = value ? cloneConfig(value) : defaultConfig()
    savedConfig.value = JSON.stringify(config.value)
  }

  async function loadStyles() {
    const sequence = ++styleSequence
    try {
      const data = await stylePresetAPI.byRegion(region.value)
      if (sequence !== styleSequence) return
      styles.value = data || []
      if (config.value && !styles.value.some(style => style.value === config.value?.style_value)) {
        config.value.style_value = styles.value[0]?.value || DEFAULT_REMAKE_STYLES[targetLang.value]
      }
    } catch { /* 风格列表失败时保留默认 key，由服务端继续校验 */ }
  }

  async function loadOptions() {
    try {
      videoConfigs.value = await aiConfigAPI.list('video') || []
      if (!modelOptions.value.some(option => option.key === modelKey.value)) modelKey.value = modelOptions.value[0]?.key || ''
    } catch { /* 无视频配置时仍可读取已有任务 */ }
  }

  async function loadTasks() {
    if (!epId.value) return
    const sequence = ++taskSequence
    loadingTasks.value = true
    try {
      const data = await overseasAPI.remakeTasks(epId.value)
      if (sequence === taskSequence) tasks.value = data || []
    } catch (err: any) {
      if (sequence === taskSequence) error.value = err.message || t('overseas.remake.tasks')
    } finally {
      if (sequence === taskSequence) loadingTasks.value = false
    }
  }

  async function pollTasks() {
    if (!epId.value) return false
    const wasActive = activeTask.value
    try {
      tasks.value = await overseasAPI.remakeTasks(epId.value) || []
      if (wasActive && !activeTask.value) opts.onChanged?.()
      return activeTask.value
    } catch { return true }
  }

  const polling = useOverseasTaskPolling(pollTasks, 3000)

  async function persistConfig(notify = true) {
    if (!config.value || !epId.value) return
    saving.value = true
    try {
      const saved = await overseasAPI.saveConfig(epId.value, cloneConfig(config.value))
      config.value = saved
      savedConfig.value = JSON.stringify(saved)
      opts.onChanged?.()
      if (notify) toast.success(t('overseas.remake.configSaved'))
    } catch (err) {
      report(err, t('overseas.remake.saveConfig'))
      throw err
    } finally { saving.value = false }
  }

  async function estimateCost() {
    if (!config.value || estimating.value) return
    estimating.value = true
    try {
      if (configDirty.value) await persistConfig(false)
      estimate.value = await overseasAPI.estimate(epId.value, generationInput.value)
      costConfirmed.value = false
    } catch (err) { report(err, t('overseas.remake.estimate')) } finally { estimating.value = false }
  }

  async function generate() {
    if (!estimate.value) {
      toast.warning(t('overseas.remake.estimateFirst'))
      return
    }
    if (!costConfirmed.value) {
      report({ code: 'COST_CONFIRMATION_REQUIRED' }, t('overseas.remake.costConfirm'))
      return
    }
    generating.value = true
    try {
      const result = await overseasAPI.generate(epId.value, { ...generationInput.value, confirmed: true, estimate: estimate.value })
      estimate.value = null
      costConfirmed.value = false
      await loadTasks()
      if (result.task_id) polling.start()
      opts.onChanged?.()
    } catch (err) { report(err, t('overseas.remake.confirmAndGenerate')) } finally { generating.value = false }
  }

  function updateShot(storyboardId: number, patch: Partial<RemakeShotConfig>) {
    const shot = config.value?.shots.find(row => row.storyboard_id === storyboardId)
    if (!shot) return
    Object.assign(shot, patch)
    if (patch.reference_mode === 'none') {
      shot.frame_source_storyboard_id = null
      shot.frame_path = null
    } else if (patch.reference_mode === 'current') {
      shot.frame_source_storyboard_id = storyboardId
    }
  }

  async function extractFrame(storyboardId: number, sourceStoryboardId: number, percent: number) {
    extractingId.value = storyboardId
    try {
      if (configDirty.value) await persistConfig(false)
      const result = await overseasAPI.extractFrame(epId.value, {
        storyboard_id: storyboardId,
        source_storyboard_id: sourceStoryboardId,
        percent,
      })
      updateShot(storyboardId, {
        reference_mode: result.reference_mode,
        frame_source_storyboard_id: result.source_storyboard_id,
        frame_path: result.frame_path,
        frame_percent: result.frame_percent,
      })
      savedConfig.value = JSON.stringify(config.value)
      opts.onChanged?.()
      toast.success(t('overseas.remake.frameReadyToast'))
    } catch (err) { report(err, t('overseas.remake.extractFrame')) } finally { extractingId.value = 0 }
  }

  async function changeAppliedVideo(child: RemakeTaskChild, restore = false) {
    if (!child.current_video_url) return
    applyingId.value = child.id
    try {
      if (restore) await overseasAPI.restore(epId.value, child.id, child.current_video_url)
      else await overseasAPI.apply(epId.value, child.id, child.current_video_url)
      await loadTasks()
      opts.onStoryboardsChanged?.()
    } catch (err) { report(err, t('overseas.remake.videoChanged')) } finally { applyingId.value = 0 }
  }

  watch(initialConfig, value => {
    if (value && (!config.value || !configDirty.value)) applyInitial(value)
  }, { immediate: true })
  watch(epId, () => {
    taskSequence++
    config.value = null
    savedConfig.value = ''
    tasks.value = []
    estimate.value = null
    applyInitial(initialConfig.value)
    loadTasks()
  }, { immediate: true })
  watch(targetLang, lang => {
    if (config.value) config.value.target_lang = lang
    loadStyles()
  }, { immediate: true })
  watch(modelOptions, options => {
    if (!options.some(option => option.key === modelKey.value)) modelKey.value = options[0]?.key || ''
  })
  watch(() => config.value?.remake_mode, mode => {
    if (mode === 'same_culture' && config.value) config.value.localization = { wardrobe: false, hair: false, props: false }
  })
  watch([config, modelKey, duration, aspectRatio, resolution], () => {
    estimate.value = null
    costConfirmed.value = false
  }, { deep: true })
  onMounted(() => { loadStyles(); loadOptions(); loadTasks() })

  return {
    config, configDirty, styles, selectedStyle, videoConfigs, modelOptions, modelKey, duration, aspectRatio, resolution,
    tasks, activeTask, loadingTasks, saving, estimating, generating, extractingId, applyingId, estimate, costConfirmed, error,
    readyStoryboards, shotRows, generationInput, formatPrice: formatEstimatePrice,
    persistConfig, estimateCost, generate, updateShot, extractFrame, changeAppliedVideo, loadTasks,
  }
}
