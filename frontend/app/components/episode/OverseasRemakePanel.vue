<template>
  <section class="u5-panel u5-remake">
    <header class="u5-panel-head">
      <div>
        <span class="u5-kicker">02 / LIGHTWEIGHT REMAKES</span>
        <h2>{{ t('overseas.remake.title') }}</h2>
        <p>{{ t('overseas.remake.description') }}</p>
      </div>
      <div class="u5-panel-actions">
        <span class="u5-badge">{{ t(`languages.${targetLang}`) }}</span>
        <button class="u5-btn" :disabled="saving || activeTask || !configDirty" @click="saveConfig">
          <Save :size="12" /> {{ saving ? t('common.saving') : t('overseas.remake.saveConfig') }}
        </button>
      </div>
    </header>

    <div v-if="error" class="u5-notice is-error">{{ error }}</div>
    <div v-if="!config" class="u5-empty">{{ t('common.loading') }}</div>
    <div v-else class="u5-remake-grid">
      <div class="u5-remake-main">
        <section class="u5-card">
          <div class="u5-card-head">
            <h3>{{ t('overseas.remake.config') }}</h3>
            <small>CONFIG / V1</small>
          </div>
          <div class="u5-form-grid">
            <label class="u5-field">
              <span>{{ t('overseas.remake.style') }}</span>
              <select v-model="config.style_value">
                <option v-for="style in styles" :key="style.value" :value="style.value">{{ style.name }}</option>
                <option v-if="!styles.length" :value="config.style_value">{{ config.style_value }}</option>
              </select>
            </label>
            <label class="u5-field">
              <span>{{ t('overseas.remake.mode') }}</span>
              <select v-model="config.remake_mode">
                <option value="same_culture">{{ t('overseas.remake.sameCulture') }}</option>
                <option value="cross_culture">{{ t('overseas.remake.crossCulture') }}</option>
              </select>
            </label>
          </div>
          <p v-if="selectedStyle?.description" class="u5-style-note">{{ selectedStyle.description }}</p>
          <div class="u5-mode-switch">
            <button type="button" :class="['u5-mode-option', config.remake_mode === 'same_culture' && 'is-active']" @click="config.remake_mode = 'same_culture'">
              <strong>{{ t('overseas.remake.sameCulture') }}</strong>
              <small>{{ t('overseas.remake.sameCultureHint') }}</small>
            </button>
            <button type="button" :class="['u5-mode-option', config.remake_mode === 'cross_culture' && 'is-active']" @click="config.remake_mode = 'cross_culture'">
              <strong>{{ t('overseas.remake.crossCulture') }}</strong>
              <small>{{ t('overseas.remake.crossCultureHint') }}</small>
            </button>
          </div>
          <div class="u5-check-row">
            <label v-for="key in ['wardrobe', 'hair', 'props']" :key="key" class="u5-check">
              <input v-model="config.localization[key]" type="checkbox" :disabled="config.remake_mode === 'same_culture'" />
              {{ t(`overseas.remake.${key}`) }}
            </label>
          </div>
        </section>

        <section class="u5-card">
          <div class="u5-card-head">
            <h3>{{ t('overseas.remake.shots') }}</h3>
            <small>{{ visualRows.length }} SHOTS</small>
          </div>
          <div v-if="!visualRows.length" class="u5-empty">{{ t('overseas.remake.noShots') }}</div>
          <div v-else class="u5-shot-list">
            <RemakeShotRow
              v-for="(row, index) in visualRows"
              :key="row.shot.storyboard_id"
              :shot="row.shot"
              :storyboard="row.storyboard"
              :earlier-shots="row.earlier"
              :index="index"
              :extracting="extractingId === row.shot.storyboard_id"
              :disabled="activeTask"
              @update="patch => updateShot(row.shot.storyboard_id, patch)"
              @extract="extractFrame"
            />
          </div>
        </section>
      </div>

      <aside class="u5-remake-side">
        <section class="u5-card">
          <div class="u5-card-head">
            <h3>{{ t('overseas.remake.generation') }}</h3>
            <small>GENERATE</small>
          </div>
          <label class="u5-field">
            <span>{{ t('overseas.remake.videoModel') }}</span>
            <select v-model="modelKey">
              <option value="" disabled>{{ t('overseas.remake.videoModel') }}</option>
              <option v-for="option in modelOptions" :key="option.key" :value="option.key">{{ option.name }} · {{ option.model }}</option>
            </select>
          </label>
          <div class="u5-form-grid" style="margin-top: 11px">
            <label class="u5-field">
              <span>{{ t('overseas.remake.duration') }}</span>
              <input v-model.number="duration" type="number" min="0.1" max="600" step="0.1" />
            </label>
            <label class="u5-field">
              <span>{{ t('overseas.remake.aspectRatio') }}</span>
              <select v-model="aspectRatio">
                <option v-for="ratio in ['16:9', '9:16', '1:1', '4:3', '3:4']" :key="ratio" :value="ratio">{{ ratio }}</option>
              </select>
            </label>
            <label class="u5-field">
              <span>{{ t('overseas.remake.resolution') }}</span>
              <select v-model="resolution">
                <option v-for="value in ['480p', '720p', '1080p', '2K']" :key="value" :value="value">{{ value }}</option>
              </select>
            </label>
          </div>
          <button class="u5-btn u5-btn-dark" style="width: 100%; margin-top: 12px" :disabled="estimating || activeTask || !selectedModel || !readyStoryboards.length" @click="estimateCost">
            <Calculator :size="12" /> {{ estimating ? t('common.loading') : t('overseas.remake.estimateNow') }}
          </button>
        </section>

        <section v-if="estimate" class="u5-estimate">
          <div class="u5-estimate-head">
            <strong>{{ t('overseas.remake.estimate') }}</strong>
            <span>#{{ estimate.model }}</span>
          </div>
          <p class="u5-style-note" style="color: #b9c9bf">{{ t('overseas.remake.estimatedCount', { count: estimate.count, seconds: estimate.seconds }) }}</p>
          <div class="u5-estimate-prices">
            <div><span>{{ t('overseas.remake.userPrice') }}</span><b>{{ formatPrice(estimate.user_price) }}</b></div>
            <div><span>{{ t('overseas.remake.listPrice') }}</span><b>{{ formatPrice(estimate.list_price) }}</b></div>
          </div>
          <small v-if="estimate.missing">{{ t('overseas.remake.priceMissing') }}</small>
          <small v-else-if="estimate.over_threshold">{{ t('overseas.remake.overThreshold', { threshold: estimate.threshold }) }}</small>
        </section>

        <section class="u5-card">
          <label class="u5-cost-confirm">
            <input v-model="costConfirmed" type="checkbox" :disabled="!estimate || activeTask" />
            <span>{{ t('overseas.remake.costConfirm') }}</span>
          </label>
          <button class="u5-btn u5-btn-accent" style="width: 100%" :disabled="generating || activeTask || !estimate || !costConfirmed || !selectedModel" @click="generate">
            <Clapperboard :size="12" /> {{ generating ? t('overseas.remake.generating') : t('overseas.remake.confirmAndGenerate') }}
          </button>
        </section>

        <section class="u5-card">
          <div class="u5-card-head">
            <h3>{{ t('overseas.remake.tasks') }}</h3>
            <button class="u5-btn" :disabled="loadingTasks" @click="loadTasks"><RefreshCw :size="11" /></button>
          </div>
          <RemakeTaskList :tasks="tasks" :storyboards="storyboards" :loading="loadingTasks" :changing-id="applyingId" @change="changeAppliedVideo" />
        </section>
      </aside>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { Calculator, Clapperboard, RefreshCw, Save } from 'lucide-vue-next'
import { useOverseasRemake } from '~/composables/episode/useOverseasRemake'
import type { LanguageCode } from '~/utils/languages'
import RemakeShotRow from '~/components/episode/RemakeShotRow.vue'
import RemakeTaskList from '~/components/episode/RemakeTaskList.vue'

const props = defineProps({
  epId: { type: Number, required: true },
  targetLang: { type: String, required: true },
  storyboards: { type: Array, required: true },
  initialConfig: { type: Object, default: null },
  defaultAspectRatio: { type: String, default: '16:9' },
})
const emit = defineEmits(['changed', 'storyboards-changed'])
const { t } = useI18n()
const epId = computed(() => props.epId)
const targetLang = computed(() => props.targetLang as LanguageCode)
const storyboards = computed(() => props.storyboards)
const initialConfig = computed(() => props.initialConfig)
const defaultAspectRatio = computed(() => props.defaultAspectRatio)
const {
  config, configDirty, styles, selectedStyle, modelOptions, modelKey, duration, aspectRatio, resolution,
  tasks, activeTask, loadingTasks, saving, estimating, generating, extractingId, estimate, costConfirmed,
  error, readyStoryboards, shotRows, formatPrice, persistConfig, estimateCost, generate, updateShot,
  extractFrame, changeAppliedVideo, loadTasks, applyingId,
} = useOverseasRemake({
  epId, targetLang, storyboards, initialConfig, defaultAspectRatio,
  onChanged: () => emit('changed'),
  onStoryboardsChanged: () => emit('storyboards-changed'),
})
const orderedStoryboards = computed(() => [...storyboards.value].sort((left, right) =>
  (left.storyboard_number || left.storyboardNumber || 0) - (right.storyboard_number || right.storyboardNumber || 0) || left.id - right.id,
))
const visualRows = computed(() => shotRows.value.map(row => {
  const position = orderedStoryboards.value.findIndex(storyboard => storyboard.id === row.shot.storyboard_id)
  return { ...row, earlier: orderedStoryboards.value.slice(0, position).filter(hasVideo) }
}))
function hasVideo(storyboard) {
  return !!(storyboard?.video_url || storyboard?.videoUrl)
}
async function saveConfig() {
  try { await persistConfig() } catch { /* 组合式函数已展示映射后的错误 */ }
}
</script>

<style scoped src="~/assets/styles/episode/overseas.css"></style>
