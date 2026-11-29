<template>
  <article class="pg-job" :class="`is-${job.status}`">
    <header class="pg-job-head">
      <div>
        <span class="pg-kicker">{{ job.kind === 'image' ? 'IMAGE JOB' : 'VIDEO JOB' }}</span>
        <h3>{{ job.job_id.slice(0, 8) }}</h3>
      </div>
      <span class="pg-status">
        <Loader2 v-if="job.status === 'queued' || job.status === 'running'" :size="12" class="pg-spin" />
        <CircleCheck v-else-if="job.status === 'succeeded'" :size="12" />
        <CircleX v-else :size="12" />
        {{ t(`openApi.jobStatus.${job.status}`) }}
      </span>
    </header>

    <dl class="pg-job-meta">
      <div><dt>{{ t('openApi.playground.model') }}</dt><dd>{{ job.model || job.provider || '—' }}</dd></div>
      <div><dt>{{ t('openApi.playground.created') }}</dt><dd>{{ formatTime(job.created_at) }}</dd></div>
      <div v-if="duration"><dt>{{ t('openApi.playground.durationUsed') }}</dt><dd>{{ duration }}</dd></div>
      <div v-if="job.usage"><dt>{{ t('openApi.playground.actualCost') }}</dt><dd :class="{ 'is-missing': job.usage.price_missing }">{{ job.usage.price_missing ? t('openApi.playground.priceMissing') : `¥${job.usage.amount.toFixed(4)}` }}</dd></div>
    </dl>

    <p v-if="job.error" class="pg-alert is-error">
      <TriangleAlert :size="14" />
      <span><b>{{ job.error.code }}</b> · {{ job.error.message }}</span>
    </p>

    <div v-if="job.outputs.length" class="pg-outputs">
      <figure v-for="output in job.outputs" :key="output.output_id" class="pg-output">
        <div class="pg-output-stage">
          <div v-if="assets[output.output_id]?.loading" class="pg-output-state"><Loader2 :size="18" class="pg-spin" /></div>
          <p v-else-if="assets[output.output_id]?.error" class="pg-output-state is-error">{{ assets[output.output_id]?.error }}</p>
          <img v-else-if="assets[output.output_id]?.url && output.kind === 'image'" :src="assets[output.output_id]?.url" :alt="t('openApi.playground.outputPreview')" />
          <video v-else-if="assets[output.output_id]?.url" :src="assets[output.output_id]?.url" controls playsinline />
          <div v-else class="pg-output-state"><Clock3 :size="18" /></div>
        </div>
        <figcaption>
          <div><strong>{{ output.kind === 'image' ? 'IMG' : 'VID' }} · {{ formatBytes(output.size_bytes) }}</strong><span>{{ output.output_id.slice(0, 8) }}</span></div>
          <button type="button" class="pg-output-download" :disabled="!assets[output.output_id]?.url" @click="download(output.output_id, output.mime_type)">
            <Download :size="13" /> {{ t('common.download') }}
          </button>
        </figcaption>
      </figure>
    </div>
    <p v-else-if="job.status === 'succeeded'" class="pg-output-state">{{ t('openApi.playground.outputPending') }}</p>
  </article>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { CircleCheck, CircleX, Clock3, Download, Loader2, TriangleAlert } from 'lucide-vue-next'
import { fetchPlaygroundOutput } from '~/api/openApi'
import type { OpenJob } from '~/api/openApi'

const props = defineProps<{ job: OpenJob }>()
const { t, locale } = useI18n()
const assets = ref<Record<string, { url?: string; loading?: boolean; error?: string }>>({})
let loadSequence = 0

const duration = computed(() => {
  if (!props.job.completed_at) return ''
  const ms = Date.parse(props.job.completed_at) - Date.parse(props.job.created_at)
  return Number.isFinite(ms) && ms >= 0 ? `${(ms / 1000).toFixed(1)}s` : ''
})

function formatTime(value: string) {
  const date = new Date(value)
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(locale.value === 'en' ? 'en-US' : 'zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(date)
    : '—'
}

function formatBytes(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function revokeAssets() {
  for (const asset of Object.values(assets.value)) if (asset.url) URL.revokeObjectURL(asset.url)
}

async function loadOutputs() {
  const sequence = ++loadSequence
  revokeAssets()
  assets.value = {}
  const outputs = props.job.outputs
  if (!outputs.length) return
  for (const output of outputs) assets.value[output.output_id] = { loading: true }
  const loaded: Array<{ id: string; url?: string; error?: string }> = await Promise.all(outputs.map(async output => {
    try {
      const blob = await fetchPlaygroundOutput(output.content_url)
      return { id: output.output_id, url: URL.createObjectURL(blob) }
    } catch (err) {
      return { id: output.output_id, error: err instanceof Error ? err.message : t('openApi.playground.outputFailed') }
    }
  }))
  if (sequence !== loadSequence) {
    for (const item of loaded) if (item.url) URL.revokeObjectURL(item.url)
    return
  }
  for (const item of loaded) assets.value[item.id] = item.url ? { url: item.url } : { error: item.error }
}

watch(() => props.job.outputs.map(output => `${output.output_id}:${output.content_url}`).join('|'), loadOutputs, { immediate: true })
onBeforeUnmount(() => { loadSequence++; revokeAssets() })

function download(outputId: string, mimeType: string) {
  const url = assets.value[outputId]?.url
  if (!url) return
  const extension = mimeType.includes('video') ? 'mp4' : mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg'
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `playground-${props.job.job_id.slice(0, 8)}-${outputId.slice(0, 8)}.${extension}`
  anchor.click()
}
</script>

<style scoped src="~/assets/styles/open-api.css"></style>
