<template>
  <div class="u5-desk">
    <header class="u5-hero">
      <div>
        <span class="u5-kicker">{{ t('overseas.kicker') }}</span>
        <h1>{{ t('overseas.title') }}</h1>
        <p>{{ t('overseas.subtitle') }}</p>
      </div>
      <div class="u5-hero-side">
        <div class="u5-passport" aria-hidden="true">
          <div><span>LOCALIZATION</span><strong>ZH → {{ targetLang.toUpperCase() }}</strong><small>SOURCE LOCKED / V1</small></div>
        </div>
        <div class="u5-source-signal">
          <div class="u5-source-signal-head">
            <span>{{ sourceReady ? t('overseas.sourceReady') : t('overseas.sourceNotReady') }}</span>
            <b>{{ sourceSubtitles.completed }}/{{ sourceSubtitles.total }}</b>
          </div>
          <div class="u5-progress"><span :style="{ width: `${sourcePercent}%` }"></span></div>
          <p>{{ sourceReady ? t('overseas.sourceReadyHint', sourceSubtitles) : t('overseas.sourceNotReadyHint') }}</p>
        </div>
      </div>
    </header>

    <div v-if="error" class="u5-notice is-error" role="alert">{{ error }}</div>
    <div v-if="loading && !overview" class="u5-loading"><span></span>{{ t('common.loading') }}</div>

    <div class="u5-language-grid" :aria-label="t('common.target')">
      <button
        v-for="language in languageCards"
        :key="language.code"
        type="button"
        :class="['u5-language-card', targetLang === language.code && 'is-active']"
        :aria-pressed="targetLang === language.code"
        @click="targetLang = language.code"
      >
        <span v-if="language.stale || language.audio_stale" class="u5-language-warning" :title="t('status.stale')"></span>
        <span class="u5-language-card-head"><strong>{{ t(`languages.${language.code}`) }}</strong><code>{{ language.code.toUpperCase() }}</code></span>
        <small>{{ t('overseas.languageProgress', { completed: language.completed, total: language.total, audio: language.audio_completed }) }}</small>
        <span class="u5-mini-progress"><span :style="{ width: `${language.percent}%` }"></span></span>
      </button>
    </div>

    <div class="u5-desk-toolbar">
      <div class="u5-tabs" role="tablist">
        <button type="button" role="tab" :aria-selected="tab === 'translation'" :class="['u5-tab', tab === 'translation' && 'is-active']" @click="tab = 'translation'">
          <Languages :size="13" /> {{ t('overseas.translationTab') }}
        </button>
        <button type="button" role="tab" :aria-selected="tab === 'remake'" :class="['u5-tab', tab === 'remake' && 'is-active']" @click="tab = 'remake'">
          <Clapperboard :size="13" /> {{ t('overseas.remakeTab') }}
        </button>
      </div>
      <div class="u5-active-strip">
        <span v-if="!activeTasks.length">{{ t('overseas.noActiveTasks') }}</span>
        <template v-else>
          <span>{{ t('overseas.activeTasks') }}:</span>
          <span v-for="task in activeTasks" :key="`${task.type}-${task.id}`" class="u5-active-task">#{{ task.id }} · {{ task.type.toUpperCase() }}</span>
        </template>
        <button class="u5-btn" :disabled="loading" @click="loadOverview()"><RefreshCw :size="11" /> {{ t('common.refresh') }}</button>
      </div>
    </div>

    <OverseasTranslationPanel v-show="tab === 'translation'" :ep-id="epId" :target-lang="targetLang" :source-ready="sourceReady" @changed="loadOverview()" />
    <OverseasRemakePanel
      v-show="tab === 'remake'"
      :ep-id="epId"
      :target-lang="targetLang"
      :storyboards="storyboards"
      :initial-config="overview?.remake_config || null"
      :default-aspect-ratio="defaultAspectRatio"
      @changed="loadOverview()"
      @storyboards-changed="refreshStoryboards"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
import { Clapperboard, Languages, RefreshCw } from 'lucide-vue-next'
import { EPISODE_WB } from '~/composables/episode/workbench-context'
import { overseasAPI } from '~/composables/useApi'
import type { OverseasOverview } from '~/api/overseas'
import { TARGET_LANGUAGE_CODES } from '~/utils/languages'
import type { LanguageCode } from '~/utils/languages'
import { overseasErrorMessage } from '~/utils/overseas-error'
import { useOverseasTaskPolling } from '~/composables/episode/useOverseasTaskPolling'
import OverseasTranslationPanel from '~/components/episode/OverseasTranslationPanel.vue'
import OverseasRemakePanel from '~/components/episode/OverseasRemakePanel.vue'

const props = defineProps({ epId: { type: Number, required: true } })
const wb = inject(EPISODE_WB, {})
const { t } = useI18n()
const epId = computed(() => props.epId)
const storyboards = computed(() => wb.sbs?.value || [])
const overview = ref<OverseasOverview | null>(null)
const loading = ref(false)
const error = ref('')
const targetLang = ref<LanguageCode>('en')
const tab = ref<'translation' | 'remake'>('translation')
let loadSequence = 0

const sourceSubtitles = computed(() => overview.value?.source_subtitles || { total: 0, completed: 0, ready: false })
const sourceReady = computed(() => sourceSubtitles.value.ready)
const sourcePercent = computed(() => sourceSubtitles.value.total ? sourceSubtitles.value.completed / sourceSubtitles.value.total * 100 : 0)
const activeTasks = computed(() => overview.value?.active_tasks || [])
const languageCards = computed(() => TARGET_LANGUAGE_CODES.map(code => {
  const stats = overview.value?.translations?.[code] || { total: 0, completed: 0, stale: 0, audio_completed: 0, audio_stale: 0 }
  return { code, ...stats, percent: stats.total ? stats.completed / stats.total * 100 : 0 }
}))
const defaultAspectRatio = computed(() => {
  const value = storyboards.value.find(row => row.video_url || row.videoUrl)?.aspect_ratio
  return ['16:9', '9:16', '1:1', '4:3', '3:4'].includes(value) ? value : '16:9'
})

async function loadOverview(silent = false) {
  if (!epId.value) return
  const sequence = ++loadSequence
  if (!silent && !overview.value) loading.value = true
  error.value = ''
  try {
    const data = await overseasAPI.overview(epId.value)
    if (sequence === loadSequence) overview.value = data
  } catch (err) {
    if (sequence === loadSequence) error.value = overseasErrorMessage(err, t, t('common.retry'))
  } finally {
    if (sequence === loadSequence) loading.value = false
  }
}

const overviewPolling = useOverseasTaskPolling(async () => {
  await loadOverview(true)
  return activeTasks.value.length > 0
}, 5000)

watch(epId, () => {
  overviewPolling.stop()
  overview.value = null
  loadOverview()
}, { immediate: true })
// 翻拍面板逐行展示 video_prompt：列表轻行切入时按需补齐全量行（幂等，已全量行不重拉）
watch(tab, (v) => {
  if (v === 'remake') storyboards.value.forEach(sb => wb.ensureSbFull?.(sb))
})
watch(() => activeTasks.value.length, count => {
  if (count) overviewPolling.start()
  else overviewPolling.stop()
}, { immediate: true })

function refreshStoryboards() {
  wb.refreshStoryboardsOnly?.()
}
</script>

<style scoped src="~/assets/styles/episode/overseas.css"></style>
