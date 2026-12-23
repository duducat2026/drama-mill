import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { canvasAPI } from '~/api/canvas'
import { ApiError } from '~/api/core'
import type { CanvasBinding, CanvasDetail, CanvasGraph, CanvasSummary } from '~/types/canvas'
import { cloneGraph, stableStringify } from '~/utils/canvas-graph'

// 会话内只持久化画布 ID；列表管理页打开画布时也写入同一 key
export const CANVAS_SESSION_KEY = 'drama_mill_canvas_id'

export function useCanvasDocument() {
  const { t } = useI18n()
  const storageKey = CANVAS_SESSION_KEY
  const canvases = ref<CanvasSummary[]>([])
  const current = ref<CanvasDetail | null>(null)
  const graph = ref<CanvasGraph | null>(null)
  const bindings = ref<CanvasBinding[]>([])
  const revision = ref(1)
  const title = ref('')
  const loading = ref(false)
  const saving = ref(false)
  const dirty = ref(false)
  const conflict = ref(false)
  const error = ref('')
  const lastSavedAt = ref('')
  let savedSnapshot = ''
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  let inFlight: Promise<CanvasDetail | null> | null = null
  let queued = false

  function rememberedId() {
    try { return sessionStorage.getItem(storageKey) || '' }
    catch { return '' }
  }

  function remember(id: string) {
    try {
      if (id) sessionStorage.setItem(storageKey, id)
      else sessionStorage.removeItem(storageKey)
    } catch { /* 隐私模式下会话存储不可用不影响画布编辑 */ }
  }

  const currentId = computed(() => current.value?.id || '')
  const saveLabel = computed(() => {
    if (saving.value) return t('common.saving')
    if (conflict.value) return t('canvas.saveConflict')
    if (dirty.value) return t('canvas.unsaved')
    return lastSavedAt.value ? t('canvas.saved') : t('canvas.ready')
  })

  function messageOf(err: unknown, fallback: string) {
    return err instanceof Error && err.message ? err.message : fallback
  }

  function updateSummary(detail: CanvasDetail) {
    const summary: CanvasSummary = {
      id: detail.id, title: detail.title, revision: detail.revision,
      node_count: detail.graph.nodes.length, created_at: detail.created_at, updated_at: detail.updated_at,
    }
    const index = canvases.value.findIndex(item => item.id === detail.id)
    if (index >= 0) canvases.value[index] = summary
    else canvases.value.unshift(summary)
  }

  function applyDetail(detail: CanvasDetail, replaceGraph = true) {
    current.value = detail
    remember(detail.id)
    revision.value = detail.revision
    title.value = detail.title
    bindings.value = detail.bindings.map(item => ({ ...item }))
    if (replaceGraph) {
      savedSnapshot = stableStringify(detail.graph)
      graph.value = cloneGraph(detail.graph)
    }
    dirty.value = !!graph.value && stableStringify(graph.value) !== savedSnapshot
    updateSummary(detail)
  }

  function clearSaveTimer() {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = null
  }

  // 移动端自动 fit 属于视图调整而非文档编辑：仅视口与基线不同时把视口并入基线，
  // 避免窄屏缩放被自动保存后污染桌面端视口；存在其他差异时不做任何事
  function syncViewOnlySnapshot() {
    if (!graph.value || !savedSnapshot) return
    const saved = JSON.parse(savedSnapshot) as CanvasGraph
    const candidate = { ...(JSON.parse(stableStringify(graph.value)) as CanvasGraph), viewport: saved.viewport }
    if (stableStringify(candidate) !== savedSnapshot) return
    savedSnapshot = stableStringify(graph.value)
    clearSaveTimer()
    dirty.value = false
  }

  function scheduleSave(delay = 800) {
    clearSaveTimer()
    if (!dirty.value || conflict.value) return
    saveTimer = setTimeout(() => { void saveNow() }, delay)
  }

  async function refreshList() {
    canvases.value = (await canvasAPI.list({ page: 1, pageSize: 50 })).items
  }

  async function open(id: string) {
    if (!id || id === currentId.value) return
    if (dirty.value) {
      const saved = await saveNow()
      if (!saved) return
    }
    loading.value = true
    error.value = ''
    conflict.value = false
    try {
      applyDetail(await canvasAPI.get(id))
    } catch (err) {
      error.value = messageOf(err, t('canvas.loadFailed'))
    } finally {
      loading.value = false
    }
  }

  async function create(name?: string, graph?: CanvasGraph) {
    if (dirty.value && !await saveNow()) return null
    loading.value = true
    error.value = ''
    conflict.value = false
    try {
      const detail = await canvasAPI.create(name?.trim() || t('canvas.defaultTitle'), graph)
      await refreshList()
      applyDetail(detail)
      return detail
    } catch (err) {
      error.value = messageOf(err, t('canvas.createFailed'))
      return null
    } finally {
      loading.value = false
    }
  }

  async function saveNow(): Promise<CanvasDetail | null> {
    if (!current.value || !graph.value) return null
    if (inFlight) {
      queued = true
      return inFlight
    }
    clearSaveTimer()
    const id = current.value.id
    const expectedRevision = revision.value
    const snapshot = stableStringify(graph.value)
    saving.value = true
    error.value = ''
    inFlight = (async () => {
      try {
        const detail = await canvasAPI.save(id, expectedRevision, graph.value!)
        savedSnapshot = stableStringify(detail.graph)
        const unchangedLocally = stableStringify(graph.value!) === stableStringify(detail.graph)
        applyDetail(detail, unchangedLocally)
        conflict.value = false
        lastSavedAt.value = new Date().toISOString()
        return detail
      } catch (err) {
        conflict.value = err instanceof ApiError && err.status === 409
        error.value = messageOf(err, conflict.value ? t('canvas.conflictMessage') : t('canvas.saveFailed'))
        return null
      } finally {
        saving.value = false
      }
    })()
    try {
      return await inFlight
    } finally {
      inFlight = null
      if (queued) {
        queued = false
        if (dirty.value && !conflict.value) scheduleSave(0)
      }
    }
  }

  async function rename(name: string) {
    if (!current.value || !name.trim()) return false
    if (dirty.value && !await saveNow()) return false
    try {
      const detail = await canvasAPI.rename(current.value.id, revision.value, name.trim())
      applyDetail(detail, false)
      error.value = ''
      return true
    } catch (err) {
      conflict.value = err instanceof ApiError && err.status === 409
      error.value = messageOf(err, t('canvas.renameFailed'))
      return false
    }
  }

  async function remove() {
    if (!current.value) return false
    if (dirty.value && !await saveNow()) return false
    const id = current.value.id
    try {
      await canvasAPI.remove(id, revision.value)
      await refreshList()
      current.value = null
      graph.value = null
      const next = canvases.value[0]
      if (next) await open(next.id)
      else await create()
      return true
    } catch (err) {
      error.value = messageOf(err, t('canvas.deleteFailed'))
      return false
    }
  }

  async function reload() {
    if (!currentId.value) return
    loading.value = true
    try {
      applyDetail(await canvasAPI.get(currentId.value))
      conflict.value = false
      error.value = ''
    } catch (err) {
      error.value = messageOf(err, t('canvas.loadFailed'))
    } finally {
      loading.value = false
    }
  }

  async function initialize() {
    loading.value = true
    try {
      await refreshList()
      const requested = rememberedId()
      const target = canvases.value.find(item => item.id === requested) || canvases.value[0]
      if (target) await open(target.id)
      else await create()
    } finally {
      loading.value = false
    }
  }

  watch(graph, () => {
    if (!current.value || !graph.value) return
    const snapshot = stableStringify(graph.value)
    if (snapshot === savedSnapshot) {
      dirty.value = false
      return
    }
    dirty.value = true
    conflict.value = false
    scheduleSave()
  }, { deep: true })

  onBeforeUnmount(() => {
    clearSaveTimer()
    if (dirty.value) void saveNow()
  })

  return {
    canvases, current, currentId, graph, bindings, revision, title, loading, saving,
    dirty, conflict, error, saveLabel, initialize, open, create, saveNow, rename, remove, reload, syncViewOnlySnapshot,
  }
}
