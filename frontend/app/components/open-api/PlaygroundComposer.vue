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

    <div class="pg-fields">
      <ModelSelect
        v-model="form.model"
        :label="t('openApi.playground.model')"
        :options="modelOptions"
        :default-label="t('openApi.playground.defaultModel')"
      />

      <label class="pg-field pg-field-wide">
        <span class="pg-label">{{ t('openApi.playground.prompt') }} <b>*</b></span>
        <textarea v-model="form.prompt" class="pg-input pg-prompt" rows="7" maxlength="8000" :placeholder="t('openApi.playground.promptPlaceholder')" />
        <span class="pg-counter">{{ form.prompt.length }} / 8000</span>
      </label>

      <template v-if="kind === 'image'">
        <label class="pg-field">
          <span class="pg-label">{{ t('openApi.playground.size') }}</span>
          <select v-model="form.size" class="pg-input">
            <option value="1920x1080">1920 × 1080</option>
            <option value="1080x1920">1080 × 1920</option>
            <option value="1024x1024">1024 × 1024</option>
            <option value="1536x1024">1536 × 1024</option>
          </select>
        </label>
        <label class="pg-field pg-field-wide">
          <span class="pg-label">{{ t('openApi.playground.referenceImages') }}</span>
          <textarea v-model="form.referenceImages" class="pg-input pg-urls" rows="3" :placeholder="t('openApi.playground.urlListPlaceholder')" />
          <span class="pg-hint">{{ t('openApi.playground.referenceHint') }}</span>
        </label>
      </template>

      <template v-else>
        <label class="pg-field">
          <span class="pg-label">{{ t('openApi.playground.duration') }}</span>
          <input v-model.number="form.duration" class="pg-input" type="number" min="1" max="30" step="1" />
        </label>
        <label class="pg-field">
          <span class="pg-label">{{ t('openApi.playground.aspectRatio') }}</span>
          <select v-model="form.aspectRatio" class="pg-input">
            <option v-for="ratio in ['16:9', '9:16', '1:1', '4:3', '3:4']" :key="ratio" :value="ratio">{{ ratio }}</option>
          </select>
        </label>
        <label class="pg-field">
          <span class="pg-label">{{ t('openApi.playground.resolution') }}</span>
          <select v-model="form.resolution" class="pg-input">
            <option v-for="item in ['480p', '720p', '1080p', '2K']" :key="item" :value="item">{{ item }}</option>
          </select>
        </label>
        <label class="pg-field pg-check">
          <input v-model="form.generateAudio" type="checkbox" />
          <span>{{ t('openApi.playground.generateAudio') }}</span>
        </label>
        <label class="pg-field pg-field-wide">
          <span class="pg-label">{{ t('openApi.playground.firstFrame') }}</span>
          <input v-model="form.firstFrameUrl" class="pg-input" type="url" placeholder="https://" />
        </label>
        <label class="pg-field pg-field-wide">
          <span class="pg-label">{{ t('openApi.playground.lastFrame') }}</span>
          <input v-model="form.lastFrameUrl" class="pg-input" type="url" placeholder="https://" />
        </label>
        <label class="pg-field pg-field-wide">
          <span class="pg-label">{{ t('openApi.playground.referenceImages') }}</span>
          <textarea v-model="form.referenceImageUrls" class="pg-input pg-urls" rows="2" :placeholder="t('openApi.playground.urlListPlaceholder')" />
        </label>
        <label class="pg-field">
          <span class="pg-label">{{ t('openApi.playground.referenceVideos') }}</span>
          <textarea v-model="form.referenceVideoUrls" class="pg-input pg-urls" rows="2" :placeholder="t('openApi.playground.urlListPlaceholder')" />
        </label>
        <label class="pg-field">
          <span class="pg-label">{{ t('openApi.playground.referenceAudio') }}</span>
          <textarea v-model="form.referenceAudioUrls" class="pg-input pg-urls" rows="2" :placeholder="t('openApi.playground.urlListPlaceholder')" />
        </label>
      </template>
    </div>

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

defineProps<{
  kind: OpenJobKind
  form: PlaygroundForm
  modelOptions: Array<{ key: string; model: string; provider: string }>
  precheck: OpenPrecheck | null
  precheckExpired: boolean
  prechecking: boolean
  submitting: boolean
  error: string
}>()
defineEmits<{
  'update:kind': [value: OpenJobKind]
  precheck: []
  submit: []
}>()
const { t } = useI18n()
</script>

<style scoped src="~/assets/styles/open-api.css"></style>
