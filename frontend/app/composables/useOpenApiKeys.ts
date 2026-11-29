import { computed, reactive, ref } from 'vue'
import { toast } from 'vue-sonner'
import { OPEN_API_SCOPES, openApiAPI } from '~/api/openApi'
import type { CallbackEvent, OpenApiCredentials, OpenApiKey, OpenApiScope, OpenApiStatus } from '~/api/openApi'

export function useOpenApiKeys() {
  const { t } = useI18n()
  const status = ref<OpenApiStatus | null>(null)
  const keys = ref<OpenApiKey[]>([])
  const callbackEvents = ref<CallbackEvent[]>([])
  const credentials = ref<OpenApiCredentials | null>(null)
  const revokeTarget = ref<OpenApiKey | null>(null)
  const createOpen = ref(false)
  const loading = ref(false)
  const busy = ref(false)
  const revoking = ref(false)
  const replayingId = ref('')
  const error = ref('')
  const form = reactive({
    name: '',
    scopes: [...OPEN_API_SCOPES] as OpenApiScope[],
    expires_at: '',
    rate_limit_per_minute: 60,
    max_active_jobs: 5,
  })

  const activeCount = computed(() => keys.value.filter(key => key.status === 'active').length)
  const canCreate = computed(() => !!form.name.trim() && form.scopes.length > 0)

  function report(err: unknown, fallback: string) {
    const message = err instanceof Error && err.message ? err.message : fallback
    error.value = message
    toast.error(message)
  }

  async function load() {
    loading.value = true
    error.value = ''
    try {
      const [nextStatus, nextKeys, events] = await Promise.all([
        openApiAPI.status(), openApiAPI.keys(), openApiAPI.callbackEvents('dead'),
      ])
      status.value = nextStatus
      keys.value = nextKeys || []
      callbackEvents.value = events || []
    } catch (err) {
      report(err, t('openApi.keys.loadFailed'))
    } finally {
      loading.value = false
    }
  }

  function resetForm() {
    form.name = ''
    form.scopes = [...OPEN_API_SCOPES]
    form.expires_at = ''
    form.rate_limit_per_minute = 60
    form.max_active_jobs = 5
  }

  function openCreate() {
    resetForm()
    error.value = ''
    createOpen.value = true
  }

  function toggleScope(scope: OpenApiScope, checked: boolean) {
    form.scopes = checked
      ? [...new Set([...form.scopes, scope])]
      : form.scopes.filter(item => item !== scope)
  }

  async function createKey() {
    if (busy.value || !canCreate.value) return
    busy.value = true
    error.value = ''
    try {
      const expiresAt = form.expires_at ? new Date(form.expires_at).toISOString() : undefined
      credentials.value = await openApiAPI.createKey({
        name: form.name.trim(),
        scopes: form.scopes,
        expires_at: expiresAt,
        rate_limit_per_minute: Number(form.rate_limit_per_minute),
        max_active_jobs: Number(form.max_active_jobs),
      })
      createOpen.value = false
      toast.success(t('openApi.keys.created'))
      await load()
    } catch (err) {
      report(err, t('openApi.keys.createFailed'))
    } finally {
      busy.value = false
    }
  }

  function askRevoke(key: OpenApiKey) {
    revokeTarget.value = key
  }

  async function confirmRevoke() {
    if (!revokeTarget.value || revoking.value) return
    revoking.value = true
    try {
      await openApiAPI.revokeKey(revokeTarget.value.id)
      revokeTarget.value = null
      toast.success(t('openApi.keys.revoked'))
      await load()
    } catch (err) {
      report(err, t('openApi.keys.revokeFailed'))
    } finally {
      revoking.value = false
    }
  }

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value)
      toast.success(t('openApi.keys.copied', { label }))
    } catch {
      toast.error(t('openApi.keys.copyFailed'))
    }
  }

  async function replay(eventId: string) {
    if (replayingId.value) return
    replayingId.value = eventId
    try {
      await openApiAPI.replayCallback(eventId)
      toast.success(t('openApi.keys.replayed'))
      await load()
    } catch (err) {
      report(err, t('openApi.keys.replayFailed'))
    } finally {
      replayingId.value = ''
    }
  }

  onMounted(load)

  return {
    status, keys, callbackEvents, credentials, revokeTarget, createOpen,
    loading, busy, revoking, replayingId, error, form, activeCount, canCreate,
    load, openCreate, toggleScope, createKey, askRevoke, confirmRevoke, copy, replay,
  }
}
