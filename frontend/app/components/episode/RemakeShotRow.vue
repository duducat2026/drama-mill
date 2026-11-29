<template>
  <article class="u5-shot-row">
    <div class="u5-shot-visual">
      <img v-if="poster" :src="poster" :alt="shotTitle" loading="lazy" />
      <span v-else>SHOT {{ String(index + 1).padStart(2, '0') }}</span>
      <b>#{{ shotNumber }}</b>
    </div>
    <div class="u5-shot-main">
      <div class="u5-shot-title">
        <strong>{{ shotTitle }}</strong>
        <span>{{ durationLabel }}</span>
      </div>
      <p class="u5-shot-prompt">{{ storyboard?.video_prompt || storyboard?.videoPrompt || storyboard?.prompt || storyboard?.description || '—' }}</p>
      <div class="u5-shot-controls">
        <label>
          <span class="u5-control-label">{{ t('overseas.remake.referenceMode') }}</span>
          <select :value="shot.reference_mode" @change="changeMode($event.target.value)">
            <option value="none">{{ t('overseas.remake.noReference') }}</option>
            <option value="current">{{ t('overseas.remake.currentFrame') }}</option>
            <option value="previous" :disabled="!earlierShots.length">{{ t('overseas.remake.previousFrame') }}</option>
          </select>
        </label>
        <label v-if="shot.reference_mode === 'previous'">
          <span class="u5-control-label">{{ t('overseas.remake.sourceShot') }}</span>
          <select :value="sourceId" @change="emit('update', { frame_source_storyboard_id: Number($event.target.value), frame_path: null })">
            <option v-for="source in earlierShots" :key="source.id" :value="source.id">#{{ shotNumberOf(source) }} · {{ source.title || `Shot ${shotNumberOf(source)}` }}</option>
          </select>
        </label>
        <label class="u5-percent">
          <span class="u5-control-label">{{ t('overseas.remake.framePercent') }}</span>
          <div class="u5-percent-control">
            <input type="range" min="0" max="100" step="1" :value="shot.frame_percent" @input="emit('update', { frame_percent: Number($event.target.value), frame_path: null })" />
            <b>{{ shot.frame_percent }}%</b>
          </div>
        </label>
      </div>
      <div class="u5-shot-foot">
        <span class="u5-frame-state">
          <img v-if="shot.frame_path" :src="mediaUrl(shot.frame_path)" alt="" />
          <span :class="['u5-badge', shot.frame_path ? 'is-completed' : 'is-pending']">{{ shot.frame_path ? t('overseas.remake.frameReady') : t('overseas.remake.frameMissing') }}</span>
        </span>
        <button class="u5-btn" :disabled="extracting || disabled || shot.reference_mode === 'none' || !sourceId" @click="extract">
          <ScanLine :size="12" /> {{ extracting ? t('overseas.remake.extracting') : t('overseas.remake.extractFrame') }}
        </button>
      </div>
    </div>
  </article>
</template>

<script setup>
import { computed } from 'vue'
import { ScanLine } from 'lucide-vue-next'
import { mediaUrl } from '~/utils/media-url'

const props = defineProps({
  shot: { type: Object, required: true },
  storyboard: { type: Object, default: null },
  earlierShots: { type: Array, default: () => [] },
  index: { type: Number, required: true },
  extracting: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(['update', 'extract'])
const { t } = useI18n()
const poster = computed(() => mediaUrl(props.storyboard?.poster_path || props.storyboard?.posterPath || props.storyboard?.image_url || props.storyboard?.imageUrl))
const shotNumber = computed(() => shotNumberOf(props.storyboard) || props.index + 1)
const shotTitle = computed(() => props.storyboard?.title || `${t('overseas.remake.shot')} ${shotNumber.value}`)
const durationLabel = computed(() => props.storyboard?.duration ? `${Number(props.storyboard.duration).toFixed(1)}s` : '—')
const sourceId = computed(() => props.shot.reference_mode === 'current'
  ? props.shot.storyboard_id
  : props.shot.frame_source_storyboard_id || props.earlierShots[0]?.id || null)

function shotNumberOf(storyboard) {
  return Number(storyboard?.storyboard_number || storyboard?.storyboardNumber || 0)
}
function changeMode(mode) {
  const source = mode === 'current'
    ? props.shot.storyboard_id
    : mode === 'previous' ? props.earlierShots[0]?.id || null : null
  emit('update', { reference_mode: mode, frame_source_storyboard_id: source, frame_path: null })
}
function extract() {
  emit('extract', props.shot.storyboard_id, sourceId.value, Number(props.shot.frame_percent))
}
</script>

<style scoped src="~/assets/styles/episode/overseas.css"></style>
