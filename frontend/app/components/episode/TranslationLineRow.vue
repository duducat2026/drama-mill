<template>
  <article :class="['u5-line', { 'is-stale': row.status === 'stale' || row.audio_status === 'stale' }]">
    <div class="u5-line-index">
      <strong>#{{ String(row.seq).padStart(2, '0') }}</strong>
      <span>{{ formatTime(row.start_ms) }} → {{ formatTime(row.end_ms) }}</span>
      <small v-if="row.speaker">{{ row.speaker }}</small>
    </div>
    <div class="u5-line-copy">
      <div class="u5-line-source">
        <span>{{ t('overseas.translation.sourceText') }}</span>
        <p>{{ row.source_text }}</p>
      </div>
      <div v-if="editing" class="u5-line-editor">
        <textarea v-model="draft" rows="2" maxlength="20000" :aria-label="t('overseas.translation.targetText')"></textarea>
        <div class="u5-line-editor-actions">
          <button class="u5-btn u5-btn-accent" :disabled="saving" @click="save">{{ saving ? t('common.saving') : t('overseas.translation.saveTranslation') }}</button>
          <button class="u5-btn" :disabled="saving" @click="editing = false">{{ t('common.cancel') }}</button>
        </div>
      </div>
      <button v-else class="u5-line-target" :disabled="!canEdit" @click="editing = true">
        <span>{{ t('overseas.translation.targetText') }}</span>
        <p>{{ row.text || t('overseas.translation.noTranslation') }}</p>
        <Pencil v-if="canEdit" :size="13" :stroke-width="1.8" />
      </button>
    </div>
    <div class="u5-line-state">
      <span :class="['u5-badge', `is-${row.status}`]">{{ translationLabel }}</span>
      <span :class="['u5-badge', `is-${row.audio_status}`]">{{ audioLabel }}</span>
      <audio v-if="row.audio_status === 'completed' && row.audio_path" :src="mediaUrl(row.audio_path)" controls preload="none"></audio>
      <small v-if="row.error || row.audio_error" class="u5-line-error" :title="row.error || row.audio_error">
        {{ row.error || row.audio_error }}
      </small>
    </div>
  </article>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { Pencil } from 'lucide-vue-next'
import { mediaUrl } from '~/utils/media-url'

const props = defineProps({
  row: { type: Object, required: true },
  saving: { type: Boolean, default: false },
})
const emit = defineEmits(['save'])
const { t } = useI18n()
const editing = ref(false)
const draft = ref(props.row.text || '')
const canEdit = computed(() => !!props.row.id && props.row.status !== 'stale')
const translationLabel = computed(() => {
  if (props.row.status === 'completed') return t('status.completed')
  if (props.row.status === 'failed') return t('overseas.translation.translationFailed')
  if (props.row.status === 'stale') return t('overseas.translation.translationStale')
  if (props.row.status === 'translating') return t('status.translating')
  return t('overseas.translation.translationPending')
})
const audioLabel = computed(() => {
  if (props.row.audio_status === 'completed') return t('overseas.translation.audioReady')
  if (props.row.audio_status === 'failed') return t('overseas.translation.audioFailed')
  if (props.row.audio_status === 'stale') return t('overseas.translation.audioStale')
  if (props.row.audio_status === 'running') return t('status.running')
  return t('overseas.translation.audioPending')
})

function formatTime(ms) {
  const safe = Math.max(0, Math.round(ms || 0))
  const minutes = Math.floor(safe / 60000)
  const seconds = Math.floor((safe % 60000) / 1000)
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(safe % 1000).padStart(3, '0')}`
}
function save() {
  if (!draft.value.trim()) return
  emit('save', props.row, draft.value)
}
watch(() => [props.row.id, props.row.text, props.row.status], () => {
  if (!editing.value) draft.value = props.row.text || ''
})
</script>

<style scoped>
.u5-line { display: grid; grid-template-columns: 118px minmax(0, 1fr) 150px; gap: 14px; padding: 14px; border: 1px solid var(--u5-line); border-radius: 10px; background: #fffdf8; }
.u5-line.is-stale { border-color: #d99b85; background: #fff7f2; }
.u5-line-index { display: flex; flex-direction: column; gap: 4px; font-family: var(--font-mono, monospace); }
.u5-line-index strong { color: var(--u5-coral); font-size: 15px; }
.u5-line-index span, .u5-line-index small { color: var(--u5-muted); font-size: 9px; }
.u5-line-copy { min-width: 0; display: flex; flex-direction: column; gap: 8px; }
.u5-line-source > span, .u5-line-target > span { color: var(--u5-muted); font: 700 8px/1.4 var(--font-mono, monospace); letter-spacing: .12em; text-transform: uppercase; }
.u5-line-source p, .u5-line-target p { margin: 3px 0 0; color: var(--u5-ink); font-size: 12px; line-height: 1.65; white-space: pre-wrap; }
.u5-line-source p { color: var(--u5-muted); }
.u5-line-target { position: relative; width: 100%; padding: 8px 28px 8px 9px; text-align: left; border: 1px dashed var(--u5-line); border-radius: 7px; background: transparent; cursor: pointer; }
.u5-line-target:hover:not(:disabled) { border-color: var(--u5-coral); background: #fff8ef; }
.u5-line-target:disabled { cursor: default; }
.u5-line-target svg { position: absolute; right: 8px; top: 9px; color: var(--u5-coral); }
.u5-line-editor textarea { width: 100%; resize: vertical; padding: 8px; color: var(--u5-ink); border: 1px solid var(--u5-coral); border-radius: 7px; outline: none; background: #fff; font: inherit; font-size: 12px; }
.u5-line-editor-actions { display: flex; gap: 6px; margin-top: 6px; }
.u5-line-state { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.u5-line-state audio { width: 100%; height: 28px; }
.u5-line-error { display: block; width: 100%; overflow: hidden; color: #a44732; font-size: 9px; text-overflow: ellipsis; white-space: nowrap; }
.u5-badge { display: inline-flex; padding: 2px 7px; color: var(--u5-muted); border: 1px solid var(--u5-line); border-radius: 99px; font: 700 9px/1.4 var(--font-mono, monospace); }
.u5-badge.is-completed { color: #22634f; border-color: #a8cbb9; background: #edf7f0; }
.u5-badge.is-failed { color: #a44732; border-color: #e4b3a4; background: #fff0ea; }
.u5-badge.is-stale { color: #9a5b16; border-color: #e2c18d; background: #fff7df; }
.u5-btn { min-height: 28px; padding: 0 10px; color: var(--u5-ink); border: 1px solid var(--u5-line); border-radius: 6px; background: #fff; font: inherit; font-size: 11px; cursor: pointer; }
.u5-btn-accent { color: #fff; border-color: var(--u5-coral); background: var(--u5-coral); }
.u5-btn:disabled { opacity: .45; cursor: not-allowed; }
@media (max-width: 760px) { .u5-line { grid-template-columns: 1fr; } .u5-line-index { flex-direction: row; flex-wrap: wrap; } .u5-line-state { flex-direction: row; flex-wrap: wrap; } }
</style>
