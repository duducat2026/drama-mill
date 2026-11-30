<template>
  <section class="pg-composer">
    <header class="pg-panel-head">
      <div>
        <span class="pg-kicker">{{ t('openApi.playground.composerKicker') }}</span>
        <h2>{{ t('openApi.playground.composerTitle') }}</h2>
      </div>
      <span class="pg-index">01</span>
    </header>

    <div class="pg-mode-switch" role="tablist" :aria-label="t('openApi.playground.mode')">
      <button type="button" role="tab" :aria-selected="kind === 'image'" :class="{ active: kind === 'image' }" @click="$emit('update:kind', 'image')">
        <Image :size="15" /> {{ t('openApi.playground.image') }}
      </button>
      <button type="button" role="tab" :aria-selected="kind === 'video'" :class="{ active: kind === 'video' }" @click="$emit('update:kind', 'video')">
        <Video :size="15" /> {{ t('openApi.playground.video') }}
      </button>
    </div>

    <GenerationParameterFields
      :kind="kind"
      :model="form.model"
      :model-options="modelOptions"
      :prompt="form.prompt"
      :params="parameterValues"
      @update:model="form.model = $event"
      @update:prompt="form.prompt = $event"
      @update:param="setParam"
    />

    <p v-if="error" class="pg-alert is-error"><TriangleAlert :size="14" /> {{ error }}</p>

    <div v-if="precheck" class="pg-precheck" :class="{ expired: precheckExpired }">
      <div class="pg-precheck-title">
        <ScanLine :size="15" />
        <strong>{{ precheckExpired ? t('openApi.playground.precheckExpired') : t('openApi.playground.precheckReady') }}</strong>
        <span>{{ precheck.request_hash.slice(7, 19) }}</span>
      </div>
      <dl class="pg-readout">
        <div><dt>{{ t('openApi.playground.resolved') }}</dt><dd>{{ precheck.resolved.provider }} / {{ precheck.resolved.model }}</dd></div>
        <div><dt>{{ t('openApi.playground.estimate') }}</dt><dd>{{ precheck.estimate.price_missing ? t('openApi.playground.priceMissing') : `¥${Number(precheck.estimate.amount || 0).toFixed(4)}` }}</dd></div>
      </dl>
      <p v-for="warning in precheck.warnings" :key="warning" class="pg-warning">{{ warning }}</p>
    </div>

    <footer class="pg-actions">
      <button type="button" class="pg-btn is-secondary" :disabled="prechecking || submitting" @click="$emit('precheck')">
        <Loader2 v-if="prechecking" :size="14" class="pg-spin" />
        <ScanLine v-else :size="14" />
        {{ prechecking ? t('openApi.playground.checking') : t('openApi.playground.check') }}
      </button>
      <button type="button" class="pg-btn is-primary" :disabled="!precheck || precheckExpired || prechecking || submitting" @click="$emit('submit')">
        <Loader2 v-if="submitting" :size="14" class="pg-spin" />
        <ArrowRight v-else :size="14" />
        {{ submitting ? t('openApi.playground.submitting') : t('openApi.playground.confirmGenerate') }}
      </button>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { ArrowRight, Image, Loader2, ScanLine, TriangleAlert, Video } from 'lucide-vue-next'
import type { OpenJobKind, OpenPrecheck } from '~/api/openApi'
import type { PlaygroundForm } from '~/composables/usePlayground'

const props = defineProps<{
  kind: OpenJobKind
  form: PlaygroundForm
  modelOptions: Array<{ key: string; model: string; provider: string }>
  precheck: OpenPrecheck | null
  precheckExpired: boolean
  prechecking: boolean
  submitting: boolean
  error: string
}>()
const parameterValues = computed(() => props.kind === 'image' ? {
  size: props.form.size,
  reference_images: props.form.referenceImages.split('\n').map(item => item.trim()).filter(Boolean),
} : {
  duration: props.form.duration,
  aspect_ratio: props.form.aspectRatio,
  resolution: props.form.resolution,
  generate_audio: props.form.generateAudio,
  first_frame_url: props.form.firstFrameUrl,
  last_frame_url: props.form.lastFrameUrl,
  reference_image_urls: props.form.referenceImageUrls.split('\n').map(item => item.trim()).filter(Boolean),
  reference_video_urls: props.form.referenceVideoUrls.split('\n').map(item => item.trim()).filter(Boolean),
  reference_audio_urls: props.form.referenceAudioUrls.split('\n').map(item => item.trim()).filter(Boolean),
})
const paramFields: Record<string, keyof PlaygroundForm> = {
  size: 'size', reference_images: 'referenceImages', duration: 'duration',
  aspect_ratio: 'aspectRatio', resolution: 'resolution', generate_audio: 'generateAudio',
  first_frame_url: 'firstFrameUrl', last_frame_url: 'lastFrameUrl',
  reference_image_urls: 'referenceImageUrls', reference_video_urls: 'referenceVideoUrls',
  reference_audio_urls: 'referenceAudioUrls',
}
function setParam(key: string, value: unknown) {
  const field = paramFields[key]
  if (!field) return
  ;(props.form as any)[field] = Array.isArray(value) ? value.join('\n') : value
}
defineEmits<{
  'update:kind': [value: OpenJobKind]
  precheck: []
  submit: []
}>()
const { t } = useI18n()
</script>

<style scoped src="~/assets/styles/open-api.css"></style>
