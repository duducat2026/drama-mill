<template>
  <section class="u5-panel u5-translation">
    <header class="u5-panel-head">
      <div>
        <span class="u5-kicker">01 / TRANSLATION</span>
        <h2>{{ t('overseas.translation.title') }}</h2>
        <p>{{ t('overseas.translation.description') }}</p>
      </div>
      <div class="u5-panel-actions">
        <button class="u5-btn" :disabled="busy || activeTask || !issueRows.length" @click="startTranslation(true, true)">
          <RefreshCw :size="13" /> {{ t('overseas.translation.retryIssues') }}
        </button>
        <button class="u5-btn" :disabled="busy || activeTask || !rows.length || !sourceReady" @click="downloadSrt">
          <Download :size="13" /> {{ t('overseas.translation.exportSrt') }}
        </button>
        <button class="u5-btn u5-btn-accent" :disabled="busy || activeTask || !rows.length || !sourceReady" @click="startTranslation(false, false)">
          <Languages :size="13" /> {{ t('overseas.translation.translateAll') }}
        </button>
      </div>
    </header>

    <div v-if="!sourceReady" class="u5-notice is-warning">{{ t('overseas.sourceNotReadyHint') }}</div>
    <div v-if="error" class="u5-notice is-error">{{ error }}</div>

    <div class="u5-translation-tools">
      <label>
        <span>{{ t('overseas.translation.textModel') }}</span>
        <select v-model="textConfigId">
          <option :value="undefined">{{ t('overseas.translation.defaultModel') }}</option>
          <option v-for="config in textConfigs.filter(item => item.is_active)" :key="config.id" :value="config.id">
            {{ config.name || config.provider }} · {{ config.provider }}
          </option>
        </select>
      </label>
      <label>
        <span>{{ t('overseas.translation.voice') }}</span>
        <select v-model="voiceId">
          <option value="">{{ t('overseas.translation.selectVoice') }}</option>
          <optgroup v-if="voiceOptions.some(voice => voice.group === 'preset')" :label="t('overseas.translation.presetVoices')">
            <option v-for="voice in voiceOptions.filter(item => item.group === 'preset')" :key="voice.key" :value="voice.key">{{ voice.name }}</option>
          </optgroup>
          <optgroup v-if="voiceOptions.some(voice => voice.group === 'mine')" :label="t('overseas.translation.myVoices')">
            <option v-for="voice in voiceOptions.filter(item => item.group === 'mine')" :key="voice.key" :value="voice.key">{{ voice.name }}</option>
          </optgroup>
        </select>
      </label>
      <button class="u5-btn u5-btn-dark" :disabled="busy || activeTask || !completedRows.length" @click="startDub">
        <Mic2 :size="13" /> {{ t('overseas.translation.dubCompleted') }} · {{ completedRows.length }}
      </button>
    </div>

    <div v-if="task" class="u5-task-strip">
      <div class="u5-task-strip-head">
        <span :class="['u5-badge', `is-${task.status}`]">{{ t(`status.${task.status}`) }}</span>
        <strong>#{{ task.id }} · {{ task.type.toUpperCase() }}</strong>
        <span>{{ t('overseas.translation.taskProgress', { completed: task.completed, total: task.total, failed: task.failed, stale: task.stale }) }}</span>
      </div>
      <div class="u5-progress"><span :style="{ width: `${task.total ? task.completed / task.total * 100 : 0}%` }"></span></div>
      <small v-if="task.error">{{ task.error }}</small>
    </div>

    <div v-if="loading" class="u5-loading"><span></span>{{ t('common.loading') }}</div>
    <div v-else-if="!rows.length" class="u5-empty">{{ t('overseas.translation.noLines') }}</div>
    <div v-else class="u5-line-list">
      <div class="u5-line-list-head">
        <strong>{{ t('overseas.translation.lines', { count: rows.length }) }}</strong>
        <span>{{ t('overseas.translation.manualHint') }}</span>
      </div>
      <TranslationLineRow v-for="row in rows" :key="row.source_subtitle_id" :row="row" :saving="savingId === row.id" @save="saveManual" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { Download, Languages, Mic2, RefreshCw } from 'lucide-vue-next'
import { useOverseasTranslation } from '~/composables/episode/useOverseasTranslation'
import type { LanguageCode } from '~/utils/languages'

const props = defineProps({
  epId: { type: Number, required: true },
  targetLang: { type: String, required: true },
  sourceReady: { type: Boolean, required: true },
})
const emit = defineEmits(['changed'])
const { t } = useI18n()
const epId = computed(() => props.epId)
const targetLang = computed(() => props.targetLang as LanguageCode)
const sourceReady = computed(() => props.sourceReady)
const {
  rows, task, activeTask, loading, busy, savingId, error, completedRows, issueRows,
  textConfigs, textConfigId, voiceId, voiceOptions, startTranslation, saveManual, downloadSrt, startDub,
} = useOverseasTranslation({ epId, targetLang, sourceReady, onChanged: () => emit('changed') })
</script>

<style scoped src="~/assets/styles/episode/overseas.css"></style>
