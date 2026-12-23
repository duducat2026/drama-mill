<template>
  <div class="cri">
    <div class="cri-head">
      <span class="cri-label">{{ t('openApi.playground.referenceImages') }}</span>
      <span class="cri-count">{{ refs.length }} / {{ max }}</span>
    </div>

    <div v-if="refs.length" class="cri-strip">
      <figure v-for="(ref, index) in refs" :key="`${ref}-${index}`" class="cri-thumb">
        <img v-if="!failed.has(ref)" :src="mediaUrl(ref)" :alt="ref" @error="failed.add(ref)" />
        <ImageOff v-else :size="16" />
        <button type="button" class="cri-remove" :title="t('canvas.removeReference')" @click="removeAt(index)"><X :size="11" /></button>
      </figure>
    </div>
    <p v-else class="cri-empty">{{ t('canvas.referenceEmpty') }}</p>

    <div class="cri-add">
      <input v-model="urlDraft" class="cri-url" type="text" maxlength="2048" :placeholder="t('canvas.referenceUrlPlaceholder')" @keydown.enter.prevent="addUrl" />
      <button type="button" class="cri-btn" :disabled="!urlDraft.trim() || refs.length >= max" @click="addUrl"><Plus :size="12" />{{ t('canvas.addReference') }}</button>
    </div>

    <div class="cri-add">
      <button type="button" class="cri-btn" :disabled="uploading || refs.length >= max" @click="fileInput?.click()">
        <Loader2 v-if="uploading" :size="12" class="cri-spin" /><Upload v-else :size="12" />{{ t('canvas.uploadReference') }}
      </button>
      <input ref="fileInput" type="file" accept="image/*" hidden @change="onFile" />
      <select v-if="assets.length" class="cri-pick" :value="''" @change="pickAsset(($event.target as HTMLSelectElement).value)">
        <option value="" disabled>{{ t('canvas.pickAsset') }}</option>
        <option v-for="asset in assets" :key="asset.id" :value="asset.id">{{ asset.label }}</option>
      </select>
    </div>

    <p v-if="error" class="cri-error">{{ error }}</p>
    <p v-else-if="refs.length >= max" class="cri-error">{{ t('canvas.referenceFull') }}</p>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { ImageOff, Loader2, Plus, Upload, X } from 'lucide-vue-next'
import { uploadAPI } from '~/api/assets'
import { mediaUrl } from '~/utils/media-url'

const props = withDefaults(defineProps<{
  refs: string[]
  assets: Array<{ id: string; label: string; url: string }>
  max?: number
}>(), { max: 10 })
const emit = defineEmits<{ update: [refs: string[]] }>()
const { t } = useI18n()
const urlDraft = ref('')
const uploading = ref(false)
const error = ref('')
const failed = ref(new Set<string>())
const fileInput = ref<HTMLInputElement>()

function push(value: string) {
  const item = value.trim()
  if (!item) return
  if (props.refs.includes(item)) { urlDraft.value = ''; return }
  if (props.refs.length >= props.max) { error.value = t('canvas.referenceFull'); return }
  error.value = ''
  emit('update', [...props.refs, item])
  urlDraft.value = ''
}
function addUrl() { push(urlDraft.value) }
function removeAt(index: number) {
  error.value = ''
  emit('update', props.refs.filter((_, i) => i !== index))
}
function pickAsset(id: string) {
  const asset = props.assets.find(item => item.id === id)
  if (asset) push(asset.url)
}
async function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  uploading.value = true
  error.value = ''
  try {
    const uploaded = await uploadAPI.image(file)
    push(uploaded.url)
  } catch (err) {
    error.value = err instanceof Error && err.message ? err.message : t('canvas.uploadFailed')
  } finally { uploading.value = false }
}
</script>

<style scoped src="~/assets/styles/canvas-reference-images.css"></style>