import { computed, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { toast } from 'vue-sonner'
import { aiConfigAPI, canvasAPI, playgroundAPI } from '~/composables/useApi'
import { ApiError } from '~/api/core'
import type { OpenJob, OpenJobKind, OpenPrecheck } from '~/api/openApi'
import type { CanvasBinding, CanvasDetail, CanvasGraph, CanvasNode } from '~/types/canvas'
import { nodeInputSignature, stableStringify } from '~/utils/canvas-graph'
import { canvasPlaygroundRequest, sha256Text } from '~/utils/canvas-request'
import { useCanvasJobPolling } from './useCanvasJobPolling'

interface GenerationOptions {
  canvasId: Ref<string>
  graph: Ref<CanvasGraph | null>
  node: Ref<CanvasNode | undefined>
  bindings: Ref<CanvasBinding[]>
  saveNow: () => Promise<CanvasDetail | null>
}

interface PendingSubmission { token: string; hash: string }

function modelsOf(config: any): string[] {
  const raw = config?.model
  if (Array.isArray(raw)) return raw.filter(Boolean)
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(Boolean) : [parsed].filter(Boolean)
  } catch { return raw ? [raw] : [] }
}

function messageOf(err: unknown, fallback: string) {
  return err instanceof Error && err.message ? err.message : fallback
}

export function useNodeGeneration(options: GenerationOptions) {
  const { t } = useI18n()
  const { canvasId, graph, node, bindings, saveNow } = options
  const configs = ref<any[]>([])
  const jobs = ref<Record<string, OpenJob>>({})
  const pending = ref<Record<string, PendingSubmission>>({})
  const precheck = ref<OpenPrecheck | null>(null)
  const precheckSignature = ref('')
  const precheckRevision = ref(0)
  const clientToken = ref('')
  const prechecking = ref(false)
  const submitting = ref(false)
  const reconciling = ref(false)
  const error = ref('')
  const nowMs = ref(Date.now())
  const currentHash = ref('')
  let expiryTimer: ReturnType<typeof setTimeout> | null = null

  const signature = computed(() => graph.value && node.value ? nodeInputSignature(graph.value, node.value) : '')
  const nodeKey = computed(() => node.value ? `${canvasId.value}:${node.value.id}` : '')
  const binding = computed(() => bindings.value.find(item => item.node_id === node.value?.id))
  const job = computed(() => binding.value?.job_id ? jobs.value[binding.value.job_id] : undefined)
  const pendingSubmission = computed(() => pending.value[nodeKey.value])
  const outputStale = computed(() => !!binding.value?.job_id && !!currentHash.value && binding.value.input_hash !== currentHash.value)
  const kind = computed<OpenJobKind | null>(() => node.value?.type === 'video' ? 'video' : node.value?.type === 'image' ? 'image' : null)
  const modelOptions = computed(() => {
    const active = configs.value.filter(item => item.service_type === kind.value && item.is_active)
      .sort((a, b) => Number(b.priority || 0) - Number(a.priority || 0))[0]
    return modelsOf(active).map(model => ({ key: model, model, provider: active?.provider || '' }))
  })
  const precheckExpired = computed(() => {
    void nowMs.value
    return !!precheck.value && Date.parse(precheck.value.expires_at) <= Date.now()
  })
  const hasActiveJob = computed(() => !!job.value && ['queued', 'running'].includes(job.value.status))

  const polling = useCanvasJobPolling(jobs)

  function clearExpiryTimer() {
    if (expiryTimer) clearTimeout(expiryTimer)
    expiryTimer = null
  }

  function scheduleExpiry() {
    clearExpiryTimer()
    nowMs.value = Date.now()
    if (!precheck.value) return
    const remaining = Date.parse(precheck.value.expires_at) - nowMs.value
    if (remaining > 0) expiryTimer = setTimeout(() => { nowMs.value = Date.now() }, Math.min(remaining + 50, 2_147_483_647))
  }

  function invalidatePrecheck() {
    precheck.value = null
    precheckSignature.value = ''
    precheckRevision.value = 0
    clientToken.value = ''
    error.value = ''
    clearExpiryTimer()
  }

  async function refreshHash() {
    currentHash.value = graph.value && node.value ? await sha256Text(signature.value) : ''
  }

  async function ensureSaved() {
    for (let attempt = 0; attempt < 5; attempt++) {
      const saved = await saveNow()
      if (!saved || saved.id !== canvasId.value) return null
      if (graph.value && stableStringify(graph.value) === stableStringify(saved.graph)) return saved
    }
    return null
  }

  async function restoreBindings() {
    if (!canvasId.value) return
    for (const item of bindings.value) {
      const key = `${canvasId.value}:${item.node_id}`
      if (item.job_id && !jobs.value[item.job_id]) {
        try { jobs.value[item.job_id] = await playgroundAPI.get(item.job_id) } catch { /* 轮询稍后重试 */ }
      } else if (!item.job_id && item.submission_state !== 'submitted') {
        pending.value[key] = { token: item.client_token, hash: item.input_hash }
      }
    }
    polling.sync()
  }

  function upsertBinding(nodeId: string, token: string, jobId: string, inputHash: string) {
    const next: CanvasBinding = {
      node_id: nodeId,
      client_token: token,
      job_id: jobId,
      request_hash: null,
      input_hash: inputHash,
      submission_state: 'submitted',
      error_code: null,
      updated_at: new Date().toISOString(),
    }
    const index = bindings.value.findIndex(item => item.node_id === nodeId)
    if (index >= 0) bindings.value[index] = next
    else bindings.value.push(next)
  }

  watch([canvasId, nodeKey, signature], () => { invalidatePrecheck(); void refreshHash() }, { immediate: true })
  watch(precheck, scheduleExpiry, { flush: 'post' })
  watch(bindings, () => { void restoreBindings() }, { deep: true, immediate: true })
  watch(canvasId, () => { jobs.value = {}; pending.value = {} })
  onBeforeUnmount(clearExpiryTimer)

  async function loadConfigs() {
    try { configs.value = await aiConfigAPI.list() || [] }
    catch (err) { error.value = messageOf(err, t('canvas.loadConfigFailed')) }
  }

  async function runPrecheck() {
    if (!graph.value || !node.value || prechecking.value || submitting.value) return
    const initial = canvasPlaygroundRequest(graph.value, node.value)
    if (!initial || !initial.prompt.trim()) {
      error.value = t('canvas.promptRequired')
      return
    }
    const key = nodeKey.value
    prechecking.value = true
    error.value = ''
    try {
      const saved = await ensureSaved()
      if (!saved) {
        error.value = t('canvas.saveBeforeGenerate')
        return
      }
      if (canvasId.value !== saved.id || nodeKey.value !== key) return
      const savedNode = saved.graph.nodes.find(item => item.id === node.value?.id)
      if (!savedNode) {
        error.value = t('canvas.saveBeforeGenerate')
        return
      }
      const request = canvasPlaygroundRequest(saved.graph, savedNode, saved.id, saved.revision)
      if (!request) return
      const next = await playgroundAPI.precheck(request)
      if (canvasId.value !== saved.id || nodeKey.value !== key) return
      if (precheckSignature.value && precheckSignature.value !== signature.value) clientToken.value = ''
      precheck.value = next
      precheckSignature.value = signature.value
      precheckRevision.value = saved.revision
      const pendingForNode = pending.value[nodeKey.value]
      const inputHash = await sha256Text(signature.value)
      if (pendingForNode?.hash === inputHash) clientToken.value = pendingForNode.token
    } catch (err) {
      precheck.value = null
      precheckSignature.value = ''
      precheckRevision.value = 0
      error.value = messageOf(err, t('canvas.precheckFailed'))
    } finally {
      prechecking.value = false
    }
  }

  async function reconcilePending() {
    const current = pending.value[nodeKey.value]
    if (!current || !node.value || !canvasId.value || reconciling.value) return false
    reconciling.value = true
    error.value = ''
    try {
      const result = await canvasAPI.reconcile(canvasId.value, node.value.id, current.token)
      if (result.found && result.job) {
        jobs.value[result.job.job_id] = result.job
        upsertBinding(node.value.id, current.token, result.job.job_id, current.hash)
        delete pending.value[nodeKey.value]
        clientToken.value = ''
        precheck.value = null
        polling.sync()
        toast.success(t('canvas.reconciled'))
        return true
      }
      error.value = t('canvas.reconcileWaiting')
      return false
    } catch (err) {
      error.value = messageOf(err, t('canvas.reconcileFailed'))
      return false
    } finally {
      reconciling.value = false
    }
  }

  async function submit() {
    if (!graph.value || !node.value || !canvasId.value || submitting.value || prechecking.value) return
    const nodeId = node.value.id
    const key = nodeKey.value
    if (!precheck.value || precheckExpired.value || precheckSignature.value !== signature.value) {
      error.value = t('canvas.precheckRequired')
      return
    }
    submitting.value = true
    error.value = ''
    try {
      const saved = await ensureSaved()
      if (!saved) {
        error.value = t('canvas.saveBeforeGenerate')
        return
      }
      if (canvasId.value !== saved.id || nodeKey.value !== key) return
      if (saved.revision !== precheckRevision.value) {
        invalidatePrecheck()
        error.value = t('canvas.precheckRequired')
        return
      }
      const savedNode = saved.graph.nodes.find(item => item.id === nodeId)
      if (!savedNode) {
        error.value = t('canvas.saveBeforeGenerate')
        return
      }
      const submissionHash = await sha256Text(nodeInputSignature(saved.graph, savedNode))
      const precheckToken = precheck.value?.precheck_token || ''
      const token = clientToken.value || pending.value[nodeKey.value]?.token || crypto.randomUUID()
      clientToken.value = token
      pending.value[nodeKey.value] = { token, hash: submissionHash }
      const next = await canvasAPI.generate(saved.id, nodeId, {
        expected_revision: saved.revision,
        client_token: token,
        precheck_token: precheckToken,
      })
      if (canvasId.value !== saved.id) return
      jobs.value[next.job_id] = next
      upsertBinding(nodeId, token, next.job_id, submissionHash)
      delete pending.value[nodeKey.value]
      clientToken.value = ''
      precheck.value = null
      precheckSignature.value = ''
      polling.sync()
      toast.success(t('canvas.submitted'))
    } catch (err) {
      error.value = messageOf(err, t('canvas.submitFailed'))
      if (!(err instanceof ApiError) || err.status >= 500) await reconcilePending()
    } finally {
      submitting.value = false
    }
  }

  onMounted(loadConfigs)

  return {
    configs, modelOptions, jobs, job, binding, pendingSubmission, outputStale, hasActiveJob,
    precheck, precheckExpired, prechecking, submitting, reconciling, error,
    runPrecheck, submit, reconcilePending, refreshHash,
  }
}
