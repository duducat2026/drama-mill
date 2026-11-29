import { computed, reactive, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { aiConfigAPI, playgroundAPI } from '~/composables/useApi'
import type { OpenJob, OpenJobKind, OpenPrecheck } from '~/api/openApi'
import type { PlaygroundRequest } from '~/api/playground'
import { useOverseasTaskPolling } from './episode/useOverseasTaskPolling'

export interface PlaygroundForm {
  prompt: string
  model: string
  size: string
  referenceImages: string
  duration: number
  aspectRatio: '16:9' | '9:16' | '1:1' | '4:3' | '3:4'
  resolution: '480p' | '720p' | '1080p' | '2K'
  generateAudio: boolean
  imageUrl: string
  firstFrameUrl: string
  lastFrameUrl: string
  referenceImageUrls: string
  referenceVideoUrls: string
  referenceAudioUrls: string
}

function modelsOf(config: any): string[] {
  const raw = config?.model
  if (Array.isArray(raw)) return raw.filter(Boolean)
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(Boolean) : [parsed].filter(Boolean)
  } catch { return raw ? [raw] : [] }
}

function lines(value: string): string[] {
  return value.split('\n').map(item => item.trim()).filter(Boolean)
}

function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback
}

export function usePlayground() {
  const { t } = useI18n()
  const kind = ref<OpenJobKind>('image')
  const form = reactive<PlaygroundForm>({
    prompt: '', model: '', size: '1920x1080', referenceImages: '', duration: 5,
    aspectRatio: '16:9', resolution: '720p', generateAudio: true,
    imageUrl: '', firstFrameUrl: '', lastFrameUrl: '',
    referenceImageUrls: '', referenceVideoUrls: '', referenceAudioUrls: '',
  })
  const configs = ref<any[]>([])
  const jobs = ref<OpenJob[]>([])
  const currentJobId = ref('')
  const precheck = ref<OpenPrecheck | null>(null)
  const clientToken = ref('')
  const loading = ref(false)
  const prechecking = ref(false)
  const submitting = ref(false)
  const error = ref('')
  const nowMs = ref(Date.now())
  let precheckExpiryTimer: ReturnType<typeof setTimeout> | null = null

  function clearPrecheckExpiryTimer() {
    if (precheckExpiryTimer) clearTimeout(precheckExpiryTimer)
    precheckExpiryTimer = null
  }

  function isPrecheckExpired(value: OpenPrecheck | null = precheck.value): boolean {
    return !!value && Date.parse(value.expires_at) <= Date.now()
  }

  function schedulePrecheckExpiry() {
    clearPrecheckExpiryTimer()
    nowMs.value = Date.now()
    if (!precheck.value) return
    const remaining = Date.parse(precheck.value.expires_at) - nowMs.value
    if (remaining <= 0) return
    precheckExpiryTimer = setTimeout(() => {
      nowMs.value = Date.now()
      precheckExpiryTimer = null
    }, Math.min(remaining + 50, 2_147_483_647))
  }

  watch(precheck, schedulePrecheckExpiry, { flush: 'post' })
  onBeforeUnmount(clearPrecheckExpiryTimer)

  const activeConfig = computed(() => configs.value
    .filter(config => config.service_type === kind.value && config.is_active)
    .sort((a, b) => Number(b.priority || 0) - Number(a.priority || 0))[0])
  const modelOptions = computed(() => modelsOf(activeConfig.value).map(model => ({
    key: model, model, provider: activeConfig.value?.provider || '',
  })))
  const currentJob = computed(() => jobs.value.find(job => job.job_id === currentJobId.value) || null)
  const precheckExpired = computed(() => {
    void nowMs.value
    return isPrecheckExpired()
  })
  const hasActiveJobs = computed(() => jobs.value.some(job => ['queued', 'running'].includes(job.status)))

  function request(): PlaygroundRequest {
    const input: PlaygroundRequest = { kind: kind.value, prompt: form.prompt.trim() }
    if (form.model) input.model = form.model
    if (kind.value === 'image') {
      input.size = form.size
      const references = lines(form.referenceImages)
      if (references.length) input.reference_images = references
    } else {
      input.duration = Number(form.duration)
      input.aspect_ratio = form.aspectRatio
      input.resolution = form.resolution
      input.generate_audio = form.generateAudio
      if (form.imageUrl.trim()) input.image_url = form.imageUrl.trim()
      if (form.firstFrameUrl.trim()) input.first_frame_url = form.firstFrameUrl.trim()
      if (form.lastFrameUrl.trim()) input.last_frame_url = form.lastFrameUrl.trim()
      const imageRefs = lines(form.referenceImageUrls)
      const videoRefs = lines(form.referenceVideoUrls)
      const audioRefs = lines(form.referenceAudioUrls)
      if (imageRefs.length) input.reference_image_urls = imageRefs
      if (videoRefs.length) input.reference_video_urls = videoRefs
      if (audioRefs.length) input.reference_audio_urls = audioRefs
    }
    return input
  }

  function invalidatePrecheck() {
    precheck.value = null
    clientToken.value = ''
    error.value = ''
  }

  watch([kind, () => ({ ...form })], invalidatePrecheck, { deep: true })

  async function loadConfigs() {
    try {
      configs.value = await aiConfigAPI.list() || []
    } catch (err) {
      error.value = messageOf(err, t('openApi.playground.loadConfigFailed'))
    }
  }

  async function loadJobs() {
    loading.value = true
    try {
      jobs.value = await playgroundAPI.list(50) || []
    } catch (err) {
      error.value = messageOf(err, t('openApi.playground.loadJobsFailed'))
    } finally {
      loading.value = false
    }
  }

  async function runPrecheck() {
    if (prechecking.value || submitting.value) return
    if (!form.prompt.trim()) {
      error.value = t('openApi.playground.promptRequired')
      return
    }
    prechecking.value = true
    error.value = ''
    try {
      const next = await playgroundAPI.precheck(request())
      if (precheck.value?.request_hash && precheck.value.request_hash !== next.request_hash) clientToken.value = ''
      precheck.value = next
    } catch (err) {
      precheck.value = null
      error.value = messageOf(err, t('openApi.playground.precheckFailed'))
    } finally {
      prechecking.value = false
    }
  }

  async function submit() {
    if (submitting.value || prechecking.value) return
    if (!precheck.value || isPrecheckExpired()) {
      nowMs.value = Date.now()
      error.value = t('openApi.playground.precheckRequired')
      return
    }
    submitting.value = true
    error.value = ''
    try {
      if (!clientToken.value) clientToken.value = crypto.randomUUID()
      const job = await playgroundAPI.submit({
        ...request(), client_token: clientToken.value, precheck_token: precheck.value.precheck_token,
      })
      jobs.value = [job, ...jobs.value.filter(item => item.job_id !== job.job_id)]
      currentJobId.value = job.job_id
      precheck.value = null
      clientToken.value = ''
      toast.success(t('openApi.playground.submitted'))
      polling.start()
    } catch (err) {
      error.value = messageOf(err, t('openApi.playground.submitFailed'))
    } finally {
      submitting.value = false
    }
  }

  async function pollJobs() {
    const active = jobs.value.filter(job => ['queued', 'running'].includes(job.status))
    if (!active.length) return false
    const results = await Promise.allSettled(active.map(job => playgroundAPI.get(job.job_id)))
    for (let index = 0; index < results.length; index++) {
      const result = results[index]
      if (result.status !== 'fulfilled') continue
      const next = result.value
      const position = jobs.value.findIndex(job => job.job_id === next.job_id)
      if (position >= 0) jobs.value[position] = next
    }
    return jobs.value.some(job => ['queued', 'running'].includes(job.status))
  }

  const polling = useOverseasTaskPolling(pollJobs, 2500)

  async function refreshJobs() {
    await loadJobs()
    if (hasActiveJobs.value) polling.start()
    else polling.stop()
  }

  onMounted(async () => {
    await Promise.all([loadConfigs(), loadJobs()])
    if (hasActiveJobs.value) polling.start()
  })

  return {
    kind, form, configs, modelOptions, jobs, currentJob, currentJobId,
    precheck, precheckExpired, loading, prechecking, submitting, error, hasActiveJobs,
    runPrecheck, submit, refreshJobs,
  }
}
