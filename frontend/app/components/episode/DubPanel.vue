<!--
  Drama Mill — 集配音面板（U3）：整集后台配音 + 链式轮询 + 单镜重配 + SRT 导出 + 清除
  AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
-->
<template>
  <div class="dub-panel">
    <div class="dub-panel-head">
      <span class="dub-panel-title">本集配音</span>
      <span v-if="job" :class="['dub-job-badge', `is-${job.status}`]">{{ jobLabel }}</span>
      <span v-else class="dim" style="font-size:11px">未发起配音（台词行由分镜描述解析）</span>
      <div class="ml-auto flex gap-1">
        <button class="btn btn-sm btn-primary" :disabled="running || !epId" @click="startDub">
          {{ running ? '配音进行中…' : '整集配音' }}
        </button>
        <button class="btn btn-sm" :disabled="!subtitles.length" @click="downloadSrt">导出 SRT</button>
        <button class="btn btn-sm btn-ghost" :disabled="running || !subtitles.length" @click="clearDub">清除配音</button>
      </div>
    </div>
    <div v-if="job?.skipped?.length" class="dub-skipped" :title="job.skipped.join('\n')">
      跳过 {{ job.skipped.length }} 项：{{ job.skipped[0] }}<template v-if="job.skipped.length > 1"> …</template>
    </div>
    <!-- 预估行：配音字符量实时汇总，金额以厂商入账为准（TTS 按字符计价） -->
    <div v-if="subtitles.length" class="dim" style="font-size:11px">
      已配音 {{ doneLines.length }}/{{ subtitles.length }} 行 · 成功合成 {{ doneChars }} 字（计费以用量记录为准）
    </div>
    <div v-if="!subtitles.length" class="dub-empty dim">暂无配音台词行</div>
    <div v-else class="dub-groups">
      <div v-for="group in grouped" :key="group.sbId" class="dub-group">
        <div class="dub-group-head">
          <span class="mono">镜头 #{{ group.sbId }}</span>
          <span class="dim" style="font-size:11px">{{ group.lines.length }} 行 · {{ (group.chars / 1000).toFixed(2) }}k 字</span>
          <button class="btn btn-sm ml-auto" :disabled="running || dubbingSb" @click="redubShot(group.sbId)">
            {{ dubbingSb === group.sbId ? '重配中…' : '重配本镜' }}
          </button>
        </div>
        <div v-for="line in group.lines" :key="line.id" class="dub-line">
          <span :class="['dub-line-dot', line.status === 'completed' ? 'ok' : 'bad']" />
          <span class="dub-line-speaker">{{ line.speaker }}</span>
          <span class="dub-line-text truncate" :title="line.error || line.text">{{ line.text }}</span>
          <span v-if="line.duration_ms" class="dim mono" style="font-size:10px">{{ (line.duration_ms / 1000).toFixed(1) }}s</span>
          <button
            v-if="line.status === 'completed' && line.audio_path"
            class="btn btn-sm btn-ghost"
            title="试听该行配音"
            @click="preview(line.audio_path)"
          >
            <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor" stroke="none"><polygon points="6 3 20 12 6 21 6 3"/></svg>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { toast } from 'vue-sonner'
import { dubAPI } from '~/composables/useApi'

const props = defineProps({ epId: { type: Number, required: true } })

const job = ref(null)
const subtitles = ref([])
const dubbingSb = ref(0)
let pollTimer = null

const running = computed(() => job.value?.status === 'running')
const jobLabel = computed(() => {
  if (!job.value) return ''
  if (job.value.status === 'running') return '配音中'
  if (job.value.status === 'done') return `完成 · ${job.value.total_chars || 0} 字 / ${((job.value.total_ms || 0) / 1000).toFixed(0)}s`
  return `失败：${job.value.error || '未知错误'}`
})

const doneLines = computed(() => subtitles.value.filter((s) => s.status === 'completed'))
const doneChars = computed(() => doneLines.value.reduce((sum, s) => sum + [...s.text].length, 0))

const grouped = computed(() => {
  const map = new Map()
  for (const s of subtitles.value) {
    if (!map.has(s.storyboard_id)) map.set(s.storyboard_id, { sbId: s.storyboard_id, lines: [], chars: 0 })
    const g = map.get(s.storyboard_id)
    g.lines.push(s)
    g.chars = [...s.text].length + g.chars
  }
  return [...map.values()]
})

async function refresh() {
  if (!props.epId) return
  try {
    const p = await dubAPI.progress(props.epId)
    job.value = p.job
    subtitles.value = p.subtitles || []
  } catch { /* 静默：面板非首屏必载 */ }
}
onMounted(refresh)
onBeforeUnmount(stopPolling)

function stopPolling() {
  if (pollTimer) { clearTimeout(pollTimer); pollTimer = null }
}

// 链式轮询：完成一次再排 3s，避免后台叠加请求（与拼接轮询同款）
function schedulePoll() {
  stopPolling()
  pollTimer = setTimeout(async () => {
    pollTimer = null
    await refresh()
    if (running.value) schedulePoll()
    else if (job.value?.status === 'done') toast.success('整集配音完成')
    else if (job.value?.status === 'failed') toast.error(job.value.error || '配音失败')
  }, 3000)
}

async function startDub() {
  try {
    const res = await dubAPI.start(props.epId)
    job.value = res.job || { status: 'running', started_at: '' }
    if (!res.started && job.value.status !== 'running') await refresh()
    else schedulePoll()
  } catch (e) {
    toast.error(e.message || '发起配音失败')
  }
}

async function redubShot(sbId) {
  dubbingSb.value = sbId
  try {
    const r = await dubAPI.dubStoryboard(props.epId, sbId)
    const failed = (r.lines || []).filter((l) => l.status === 'failed')
    if (failed.length) toast.error(`本镜 ${failed.length} 行失败：${failed[0].error || ''}`.slice(0, 120))
    else toast.success(`本镜配音完成 ${r.totalChars} 字`)
    await refresh()
  } catch (e) {
    toast.error(e.message || '重配失败')
  } finally {
    dubbingSb.value = 0
  }
}

async function downloadSrt() {
  try {
    const res = await dubAPI.srt(props.epId)
    if (res.warnings?.length) toast.warning(`SRT 有 ${res.warnings.length} 条降级警告：${res.warnings[0]}`)
    const blob = new Blob([res.srt], { type: 'application/x-subrip;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `episode-${props.epId}.srt`
    a.click()
    URL.revokeObjectURL(a.href)
    await refresh() // 导出会回写时间轴 start_ms/end_ms
  } catch (e) {
    toast.error(e.message || 'SRT 导出失败')
  }
}

async function clearDub() {
  try {
    const res = await dubAPI.clear(props.epId)
    toast.success(`已清除 ${res.removed ?? 0} 行配音`)
    await refresh()
  } catch (e) {
    toast.error(e.message || '清除失败')
  }
}

let audioEl = null
function preview(audioPath) {
  if (audioEl) { audioEl.pause(); audioEl = null }
  audioEl = new Audio('/' + audioPath)
  audioEl.play().catch(() => toast.error('音频试听失败，文件可能已清理'))
}
</script>

<style scoped>
.dub-panel { display: flex; flex-direction: column; gap: 8px; }
.dub-panel-head { display: flex; align-items: center; gap: 8px; }
.dub-panel-title { font-size: 12px; font-weight: 600; }
.dub-job-badge { font-size: 11px; padding: 1px 8px; border-radius: 10px; border: 1px solid var(--border, #333); }
.dub-job-badge.is-running { color: #eab308; }
.dub-job-badge.is-done { color: #22c55e; }
.dub-job-badge.is-failed { color: #ef4444; }
.dub-skipped { font-size: 11px; color: #eab308; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dub-empty { font-size: 11px; padding: 8px 0; }
.dub-groups { display: flex; flex-direction: column; gap: 6px; max-height: 320px; overflow-y: auto; }
.dub-group { border: 1px solid var(--border, #2a2a2a); border-radius: 8px; padding: 6px 8px; }
.dub-group-head { display: flex; align-items: center; gap: 8px; font-size: 11px; margin-bottom: 4px; }
.dub-line { display: flex; align-items: center; gap: 6px; font-size: 11px; padding: 2px 0; }
.dub-line-dot { width: 6px; height: 6px; border-radius: 50%; background: #666; flex-shrink: 0; }
.dub-line-dot.ok { background: #22c55e; }
.dub-line-dot.bad { background: #ef4444; }
.dub-line-speaker { color: var(--text-dim, #999); flex-shrink: 0; }
.dub-line-text { flex: 1; min-width: 0; }
</style>
