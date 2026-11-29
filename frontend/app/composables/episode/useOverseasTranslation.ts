import { computed, ref, watch } from 'vue'
import type { Ref } from 'vue'
import { toast } from 'vue-sonner'
import { aiConfigAPI, overseasAPI, voiceAPI } from '~/composables/useApi'
import type { LanguageCode } from '~/utils/languages'
import type { TranslationRow, TranslationStartInput, TranslationTask } from '~/api/overseas'
import { isOverseasError, overseasErrorMessage } from '~/utils/overseas-error'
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

export function useOverseasTranslation(opts: {
  epId: Ref<number>
  targetLang: Ref<LanguageCode>
  sourceReady: Ref<boolean>
  onChanged?: () => void
}) {
  const { epId, targetLang, sourceReady } = opts
  const { t } = useI18n()
  const rows = ref<TranslationRow[]>([])
  const task = ref<TranslationTask | null>(null)
  const loading = ref(false)
  const busy = ref(false)
  const savingId = ref(0)
  const error = ref('')
  const textConfigs = ref<any[]>([])
  const voices = ref<{ preset: any[]; mine: any[] }>({ preset: [], mine: [] })
  const textConfigId = ref<number | undefined>()
  const voiceId = ref('')
  let loadSequence = 0

  const activeTask = computed(() => task.value?.status === 'processing')
  const completedRows = computed(() => rows.value.filter(row => row.status === 'completed'))
  const issueRows = computed(() => rows.value.filter(row => row.status === 'failed' || row.status === 'stale'))
  const textModelOptions = computed(() => textConfigs.value.flatMap(config =>
    modelsOf(config).map(model => ({ key: `${config.id}:${model}`, configId: config.id, model, name: config.name || config.provider })),
  ))
  const voiceOptions = computed(() => [
    ...(voices.value.preset || []).map((voice: any) => ({ ...voice, group: 'preset' })),
    ...(voices.value.mine || []).map((voice: any) => ({ ...voice, group: 'mine' })),
  ])

  function report(err: unknown, fallback: string) {
    toast.error(overseasErrorMessage(err, t, fallback))
  }

  async function loadRows() {
    if (!epId.value) return
    const sequence = ++loadSequence
    loading.value = true
    error.value = ''
    try {
      const data = await overseasAPI.translations(epId.value, targetLang.value)
      if (sequence === loadSequence) rows.value = data || []
    } catch (err: any) {
      if (sequence === loadSequence) error.value = err.message || t('overseas.translation.noLines')
    } finally {
      if (sequence === loadSequence) loading.value = false
    }
  }

  async function loadOptions() {
    try {
      const [configs, voiceGroups] = await Promise.all([aiConfigAPI.list('text'), voiceAPI.list()])
      textConfigs.value = configs || []
      voices.value = voiceGroups || { preset: [], mine: [] }
    } catch { /* 下拉失败不阻塞已加载的字幕行 */ }
  }

  async function pollTask() {
    if (!task.value || !epId.value) return false
    try {
      const next = await overseasAPI.translationTask(epId.value, task.value.id)
      task.value = next
      if (next.status !== 'processing') {
        await loadRows()
        opts.onChanged?.()
        if (next.status === 'failed') toast.error(next.error || t('status.failed'))
      }
      return next.status === 'processing'
    } catch (err) {
      report(err, t('common.retry'))
      return true
    }
  }

  const polling = useOverseasTaskPolling(pollTask)

  function beginTask(id: number, type: 'translate' | 'tts') {
    task.value = {
      id, type, status: 'processing', error: null, created_at: '', updated_at: '', completed_at: null,
      total: 0, completed: 0, failed: 0, stale: 0,
    }
    polling.start()
    opts.onChanged?.()
  }

  async function startTranslation(retry = false, onlyIssues = false) {
    if (!sourceReady.value) {
      report({ code: 'SOURCE_SUBTITLES_NOT_READY' }, t('overseas.sourceNotReady'))
      return
    }
    if (busy.value || !rows.value.length) return
    const selected = onlyIssues ? issueRows.value : rows.value
    const ids = selected.map(row => row.id).filter((id): id is number => !!id)
    if (onlyIssues && !ids.length) {
      toast.warning(t('overseas.translation.translateFirst'))
      return
    }
    busy.value = true
    const input: TranslationStartInput = {
      target_lang: targetLang.value,
      config_id: textConfigId.value || undefined,
      batch_size: 20,
      translation_ids: onlyIssues ? ids : undefined,
    }
    try {
      const result = retry
        ? await overseasAPI.retryTranslation(epId.value, input)
        : await overseasAPI.startTranslation(epId.value, input)
      if (result.task_id) beginTask(result.task_id, 'translate')
      toast.success(t(retry ? 'overseas.translation.retryStarted' : 'overseas.translation.started'))
    } catch (err) { report(err, t('common.retry')) } finally { busy.value = false }
  }

  async function saveManual(row: TranslationRow, text: string) {
    if (!row.id || !row.updated_at) return
    savingId.value = row.id
    try {
      await overseasAPI.updateTranslation(epId.value, row.id, {
        text: text.trim(),
        expected_updated_at: row.updated_at,
        expected_source_hash: row.source_hash,
      })
      toast.success(t('overseas.translation.saved'))
      await loadRows()
      opts.onChanged?.()
    } catch (err) {
      if (isOverseasError(err, 'TRANSLATION_STALE')) await loadRows()
      report(err, t('overseas.translation.saveTranslation'))
    } finally { savingId.value = 0 }
  }

  async function downloadSrt() {
    try {
      const result = await overseasAPI.srt(epId.value, targetLang.value)
      if (result.warnings?.length) toast.warning(result.warnings[0])
      const blob = new Blob([result.srt], { type: 'application/x-subrip;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = result.filename
      anchor.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      toast.success(t('overseas.translation.srtReady'))
    } catch (err) { report(err, t('overseas.translation.exportSrt')) }
  }

  async function startDub() {
    if (!voiceId.value) {
      toast.warning(t('overseas.translation.selectVoiceFirst'))
      return
    }
    const ids = completedRows.value.map(row => row.id).filter((id): id is number => !!id)
    if (!ids.length) {
      toast.warning(t('overseas.translation.translateFirst'))
      return
    }
    busy.value = true
    try {
      const result = await overseasAPI.dub(epId.value, targetLang.value, { voice_id: voiceId.value, translation_ids: ids })
      if (result.task_id) beginTask(result.task_id, 'tts')
      toast.success(t('overseas.translation.dubStarted'))
    } catch (err) { report(err, t('overseas.translation.dubCompleted')) } finally { busy.value = false }
  }

  watch([epId, targetLang], () => {
    loadSequence++
    rows.value = []
    task.value = null
    polling.stop()
    loadRows()
  }, { immediate: true })
  onMounted(loadOptions)

  return {
    rows, task, activeTask, loading, busy, savingId, error, completedRows, issueRows,
    textConfigs, textConfigId, textModelOptions, voices, voiceId, voiceOptions,
    startTranslation, saveManual, downloadSrt, startDub, loadRows,
  }
}
