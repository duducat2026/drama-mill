/*
 * Drama Mill — AI 短剧自动化生产平台（U4 轻量剪辑台）
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */
import { computed, onBeforeUnmount, onMounted, onUnmounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { toast } from 'vue-sonner'
import { downloadJianyingDraft, editAPI } from '~/api/edit'
import { mergeAPI } from '~/api/production'

const emptyConfig = () => ({
  schema: 1, name: '剪辑工程', subtitle_enabled: false, dub_enabled: false,
  subtitle_lang: 'source', dub_lang: 'source', clips: [],
})

export function useEditProject(epId: any, onRendered?: () => void | Promise<void>) {
  const project = ref<any>(null)
  const config = ref<any>(emptyConfig())
  const loading = ref(false)
  const saving = ref(false)
  const rendering = ref(false)
  const exporting = ref(false)
  const error = ref('')
  const savedSnapshot = ref('')
  const renderStatus = ref<any>(null)
  const exportVersion = ref<5 | 6>(5)
  const draftRoot = ref('')
  const draftName = ref('')
  let pollTimer: ReturnType<typeof setTimeout> | null = null

  const dirty = computed(() => !!savedSnapshot.value && JSON.stringify(config.value) !== savedSnapshot.value)
  const storyboards = computed(() => project.value?.storyboards || [])
  const warnings = computed(() => project.value?.warnings || [])
  const readyCount = computed(() => config.value.clips.filter((clip: any) => {
    const sb = storyboards.value.find((row: any) => row.id === clip.storyboard_id)
    return clip.enabled && sb?.ready
  }).length)

  const previewDurationMs = computed(() => config.value.clips.reduce((total: number, clip: any) => {
    if (!clip.enabled) return total
    const sb = storyboards.value.find((row: any) => row.id === clip.storyboard_id)
    if (!sb?.ready) return total
    const out = clip.trim_out_ms ?? sb.duration_ms
    return total + Math.max(0, out - clip.trim_in_ms) / clip.speed
  }, 0))

  const timelineSegments = computed(() => {
    const total = previewDurationMs.value || 1
    let cursor = 0
    return config.value.clips.flatMap((clip: any, index: number) => {
      const sb = storyboards.value.find((row: any) => row.id === clip.storyboard_id)
      if (!clip.enabled || !sb?.ready) return []
      const out = clip.trim_out_ms ?? sb.duration_ms
      const duration = Math.max(0, out - clip.trim_in_ms) / clip.speed
      const segment = { id: clip.storyboard_id, index, duration, start: cursor, width: duration / total * 100, sb }
      cursor += duration
      return [segment]
    })
  })

  function applyResponse(data: any) {
    project.value = data
    config.value = JSON.parse(JSON.stringify(data.config || emptyConfig()))
    savedSnapshot.value = JSON.stringify(config.value)
    if (!draftName.value) draftName.value = config.value.name || ''
  }

  async function load() {
    if (!epId.value) return
    loading.value = true
    error.value = ''
    try { applyResponse(await editAPI.get(epId.value)) } catch (err: any) {
      error.value = err.message || '工程读取失败'
    } finally { loading.value = false }
  }

  async function persist(notify = true): Promise<any> {
    if (!epId.value || saving.value) throw new Error('工程正在保存，请稍候')
    saving.value = true
    error.value = ''
    try {
      const data = await editAPI.save(epId.value, config.value)
      applyResponse(data)
      if (notify) toast.success('剪辑工程已保存')
      return data
    } catch (err: any) {
      error.value = err.message || '工程保存失败'
      throw err
    } finally { saving.value = false }
  }

  async function resetProject() {
    saving.value = true
    error.value = ''
    try {
      applyResponse(await editAPI.reset(epId.value))
      toast.success('已恢复默认剪辑工程')
    } catch (err: any) {
      error.value = err.message || '工程重置失败'
      toast.error(error.value)
    } finally { saving.value = false }
  }

  function updateClip(storyboardId: number, key: string, value: any) {
    const clip = config.value.clips.find((row: any) => row.storyboard_id === storyboardId)
    if (clip) clip[key] = value
  }

  function moveClip(storyboardId: number, delta: number) {
    const clips = config.value.clips
    const from = clips.findIndex((row: any) => row.storyboard_id === storyboardId)
    const to = from + delta
    if (from < 0 || to < 0 || to >= clips.length) return
    const [clip] = clips.splice(from, 1)
    clips.splice(to, 0, clip)
  }

  function stopPolling() {
    if (pollTimer) clearTimeout(pollTimer)
    pollTimer = null
  }

  async function pollRender() {
    try {
      renderStatus.value = await mergeAPI.status(epId.value)
      const status = renderStatus.value?.status
      if (status === 'completed') {
        rendering.value = false
        toast.success('编辑版 MP4 已生成')
        await onRendered?.()
        return
      }
      if (status === 'failed') {
        rendering.value = false
        toast.error(renderStatus.value?.error_msg || '编辑版渲染失败')
        return
      }
    } catch { /* 网络抖动继续轮询，最终状态以 merge 记录为准 */ }
    pollTimer = setTimeout(pollRender, 2500)
  }

  async function render() {
    if (rendering.value) return
    rendering.value = true
    error.value = ''
    try {
      if (dirty.value) await persist(false)
      const started = await editAPI.render(epId.value)
      renderStatus.value = { id: started.merge_id, status: 'processing' }
      toast.success('编辑版渲染已开始')
      stopPolling()
      pollTimer = setTimeout(pollRender, 2000)
    } catch (err: any) {
      rendering.value = false
      error.value = err.message || '渲染发起失败'
      toast.error(error.value)
    }
  }

  async function exportDraft() {
    if (!draftRoot.value.trim()) {
      toast.error('请填写本机剪映草稿目录')
      return
    }
    exporting.value = true
    error.value = ''
    try {
      if (dirty.value) await persist(false)
      await downloadJianyingDraft(epId.value, {
        version: exportVersion.value,
        draftRoot: draftRoot.value,
        draftName: draftName.value,
      })
      toast.success('剪映草稿 ZIP 已下载')
    } catch (err: any) {
      error.value = err.message || '草稿导出失败'
      toast.error(error.value)
    } finally { exporting.value = false }
  }

  function formatTime(ms: number) {
    const safe = Math.max(0, Math.round(ms || 0))
    const minutes = Math.floor(safe / 60000)
    const seconds = Math.floor((safe % 60000) / 1000)
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(safe % 1000).padStart(3, '0')}`
  }

  function confirmLeaveEdit(to: any, from: any) {
    if (to.path === from.path) return true
    if (saving.value) { toast.warning('剪辑工程正在保存，请稍候'); return false }
    return !dirty.value || window.confirm('剪辑工程尚未保存，确定放弃更改并离开？')
  }
  onBeforeRouteLeave(confirmLeaveEdit)
  onBeforeRouteUpdate(confirmLeaveEdit)

  function warnBeforeUnload(event: BeforeUnloadEvent) {
    if (!dirty.value && !saving.value) return
    event.preventDefault()
    event.returnValue = ''
  }

  watch(epId, () => { stopPolling(); renderStatus.value = null; load() }, { immediate: true })
  onMounted(() => window.addEventListener('beforeunload', warnBeforeUnload))
  onBeforeUnmount(() => window.removeEventListener('beforeunload', warnBeforeUnload))
  onUnmounted(stopPolling)
  return {
    project, config, loading, saving, rendering, exporting, error, dirty, storyboards, warnings,
    readyCount, previewDurationMs, timelineSegments, renderStatus, exportVersion, draftRoot, draftName,
    load, persist, resetProject, updateClip, moveClip, render, exportDraft, formatTime,
  }
}
