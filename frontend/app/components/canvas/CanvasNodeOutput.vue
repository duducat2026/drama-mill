<template>
  <div class="node-output" :class="{ 'is-stale': stale }">
    <div class="no-stage">
      <div v-if="loading" class="no-state"><Loader2 :size="18" class="no-spin" /></div>
      <p v-else-if="error" class="no-state is-error">{{ error }}</p>
      <img v-else-if="url && output?.kind === 'image'" :src="url" :alt="t('openApi.playground.outputPreview')" />
      <video v-else-if="url" :src="url" controls playsinline />
      <div v-else class="no-state"><Clock3 :size="18" /></div>
      <span v-if="stale" class="no-stale">{{ t('canvas.staleOutput') }}</span>
    </div>
    <div v-if="output" class="no-foot">
      <span>{{ output.kind.toUpperCase() }} · {{ formatBytes(output.size_bytes) }}</span>
      <button v-if="output.kind === 'image'" type="button" :disabled="!url" :title="t('canvas.saveToProject')" @click="saveOpen = true"><FolderPlus :size="12" /></button>
      <button type="button" :disabled="!url" :title="t('common.download')" @click="download"><Download :size="12" /></button>
    </div>
    <CanvasSaveToProjectDialog
      :open="saveOpen"
      :content-url="output?.content_url || ''"
      :mime-type="output?.mime_type || 'image/png'"
      :default-name="nodeName || t('canvas.saveDefaultName')"
      @cancel="saveOpen = false"
      @saved="saveOpen = false"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Clock3, Download, FolderPlus, Loader2 } from 'lucide-vue-next'
import { fetchPlaygroundOutput } from '~/api/openApi'
import type { OpenJob } from '~/api/openApi'

const props = defineProps<{ job?: OpenJob; stale?: boolean; nodeName?: string }>()
const { t } = useI18n()
const output = computed(() => props.job?.outputs[0])
const url = ref('')
const loading = ref(false)
const error = ref('')
const saveOpen = ref(false)
let sequence = 0

function revoke() { if (url.value) URL.revokeObjectURL(url.value); url.value = '' }
function formatBytes(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}
async function load() {
  const current = ++sequence
  revoke()
  error.value = ''
  loading.value = !!output.value
  if (!output.value) return
  try {
    const blob = await fetchPlaygroundOutput(output.value.content_url)
    if (current !== sequence) return
    url.value = URL.createObjectURL(blob)
  } catch (err) {
    if (current === sequence) error.value = err instanceof Error ? err.message : t('canvas.outputFailed')
  } finally {
    if (current === sequence) loading.value = false
  }
}
watch(() => props.job?.outputs.map(item => `${item.output_id}:${item.content_url}`).join('|'), load, { immediate: true })
onBeforeUnmount(() => { sequence++; revoke() })

function download() {
  const item = output.value
  if (!item || !url.value) return
  const extension = item.mime_type.includes('video') ? 'mp4' : item.mime_type.includes('png') ? 'png' : item.mime_type.includes('webp') ? 'webp' : 'jpg'
  const anchor = document.createElement('a')
  anchor.href = url.value
  anchor.download = `canvas-${props.job?.job_id.slice(0, 8)}-${item.output_id.slice(0, 8)}.${extension}`
  anchor.click()
}
</script>

<style scoped src="~/assets/styles/canvas-node-output.css"></style>
