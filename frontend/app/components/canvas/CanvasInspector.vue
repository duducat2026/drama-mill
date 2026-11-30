<template>
  <aside class="canvas-inspector">
    <header class="ci-head">
      <div><span class="ci-kicker">NODE INSPECTOR</span><h2>{{ t('canvas.inspector') }}</h2></div>
      <span class="ci-index">{{ node ? node.type.toUpperCase() : '—' }}</span>
    </header>

    <div v-if="!node" class="ci-empty">
      <ScanLine :size="24" />
      <strong>{{ t('canvas.noSelection') }}</strong>
      <p>{{ t('canvas.selectNodeHint') }}</p>
    </div>

    <template v-else>
      <label class="ci-field">
        <span>{{ t('canvas.label') }}</span>
        <input :value="node.label" maxlength="80" @input="$emit('update', node.id, { label: ($event.target as HTMLInputElement).value })" />
      </label>

      <template v-if="node.type === 'text'">
        <label class="ci-field">
          <span>{{ t('canvas.textContent') }}</span>
          <textarea :value="node.text || ''" rows="10" maxlength="8000" @input="$emit('update', node.id, { text: ($event.target as HTMLTextAreaElement).value })" />
        </label>
        <p class="ci-hint">{{ t('canvas.textHint') }}</p>
      </template>

      <template v-else>
        <p v-if="linked" class="ci-linked"><Link2 :size="13" />{{ t('canvas.linkedPrompt') }}</p>
        <OpenApiGenerationParameterFields
          :kind="node.type"
          :model="node.model || ''"
          :model-options="modelOptions"
          :prompt="node.prompt || ''"
          :params="node.params || {}"
          @update:model="$emit('update', node.id, { model: $event })"
          @update:prompt="$emit('update', node.id, { prompt: $event })"
          @update:param="(key, value) => $emit('param', node.id, key, value)"
        />

        <p v-if="error" class="ci-alert"><TriangleAlert :size="13" />{{ error }}</p>

        <div v-if="precheck" class="ci-precheck" :class="{ expired: precheckExpired }">
          <strong>{{ precheckExpired ? t('canvas.precheckExpired') : t('canvas.precheckReady') }}</strong>
          <dl>
            <div><dt>{{ t('canvas.resolved') }}</dt><dd>{{ precheck.resolved.provider }} / {{ precheck.resolved.model }}</dd></div>
            <div><dt>{{ t('canvas.estimate') }}</dt><dd>{{ precheck.estimate.price_missing ? t('canvas.priceMissing') : `¥${Number(precheck.estimate.amount || 0).toFixed(4)}` }}</dd></div>
          </dl>
          <p v-for="warning in precheck.warnings" :key="warning">{{ warning }}</p>
        </div>

        <div v-if="job" class="ci-job">
          <div><span>{{ job.job_id.slice(0, 8) }}</span><strong>{{ t(`openApi.jobStatus.${job.status}`) }}</strong></div>
          <p v-if="job.error">{{ job.error.code }} · {{ job.error.message }}</p>
          <p v-if="outputStale" class="ci-stale">{{ t('canvas.staleOutput') }}</p>
        </div>

        <div class="ci-actions">
          <button type="button" class="ci-btn" :disabled="prechecking || submitting" @click="$emit('precheck')">
            <Loader2 v-if="prechecking" :size="13" class="ci-spin" /><ScanLine v-else :size="13" />{{ prechecking ? t('canvas.checking') : t('canvas.check') }}
          </button>
          <button type="button" class="ci-btn is-primary" :disabled="!precheck || precheckExpired || prechecking || submitting" @click="$emit('submit')">
            <Loader2 v-if="submitting" :size="13" class="ci-spin" /><ArrowRight v-else :size="13" />{{ submitting ? t('canvas.submitting') : t('canvas.confirmGenerate') }}
          </button>
        </div>
        <button v-if="pending" type="button" class="ci-reconcile" :disabled="reconciling" @click="$emit('reconcile')">
          <RefreshCw :size="12" :class="{ 'ci-spin': reconciling }" />{{ reconciling ? t('canvas.reconciling') : t('canvas.reconcile') }}
        </button>
      </template>
    </template>
  </aside>
</template>

<script setup lang="ts">
import { ArrowRight, Link2, Loader2, RefreshCw, ScanLine, TriangleAlert } from 'lucide-vue-next'
import type { OpenJob, OpenPrecheck } from '~/api/openApi'
import type { CanvasBinding, CanvasNode } from '~/types/canvas'

defineProps<{
  node?: CanvasNode
  modelOptions: Array<{ key: string; model: string; provider: string }>
  linked: boolean
  precheck: OpenPrecheck | null
  precheckExpired: boolean
  prechecking: boolean
  submitting: boolean
  reconciling: boolean
  error: string
  job?: OpenJob
  binding?: CanvasBinding
  pending: boolean
  outputStale: boolean
}>()
defineEmits<{
  update: [id: string, patch: Partial<CanvasNode>]
  param: [id: string, key: string, value: unknown]
  precheck: []
  submit: []
  reconcile: []
}>()
const { t } = useI18n()
</script>

<style scoped src="~/assets/styles/canvas-inspector.css"></style>
