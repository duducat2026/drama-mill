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

        <CanvasReferenceImages
          :refs="referenceList"
          :assets="imageAssets"
          @update="$emit('param', node.id, referenceKey, $event)"
        />

        <div class="ci-source">
          <button type="button" class="ci-btn" :disabled="uploading" @click="sourceInput?.click()">
            <Loader2 v-if="uploading" :size="13" class="ci-spin" /><Upload v-else :size="13" />{{ t('canvas.uploadSource') }}
          </button>
          <input ref="sourceInput" type="file" :accept="node.type === 'image' ? 'image/*' : 'video/*'" hidden @change="onSourceFile" />
          <span v-if="sourceUrl" class="ci-source-name" :title="sourceUrl">{{ sourceUrl.split('/').pop() }}</span>
        </div>

        <div v-if="node.type === 'image'" class="ci-reverse">
          <button type="button" class="ci-btn" :disabled="reversing || !canReverse" @click="$emit('reverse')">
            <Loader2 v-if="reversing" :size="13" class="ci-spin" /><Sparkles v-else :size="13" />{{ reversing ? t('canvas.reversing') : t('canvas.reversePrompt') }}
          </button>
          <span class="ci-reverse-hint">{{ t('canvas.reverseHint') }}</span>
        </div>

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
import { computed, ref } from 'vue'
import { ArrowRight, Link2, Loader2, RefreshCw, ScanLine, Sparkles, TriangleAlert, Upload } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { uploadAPI } from '~/api/assets'
import type { OpenJob, OpenPrecheck } from '~/api/openApi'
import type { CanvasBinding, CanvasNode } from '~/types/canvas'

const props = defineProps<{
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
  imageAssets: Array<{ id: string; label: string; url: string }>
  reversing: boolean
}>()
const emit = defineEmits<{
  update: [id: string, patch: Partial<CanvasNode>]
  param: [id: string, key: string, value: unknown]
  precheck: []
  submit: []
  reconcile: []
  reverse: []
}>()
const { t } = useI18n()
const uploading = ref(false)
const sourceInput = ref<HTMLInputElement>()

const referenceKey = computed(() => props.node?.type === 'image' ? 'reference_images' : 'reference_image_urls')
const referenceList = computed(() => {
  const raw = props.node?.params?.[referenceKey.value]
  return Array.isArray(raw) ? raw.filter((item): item is string => typeof item === 'string') : []
})
const sourceUrl = computed(() => typeof props.node?.params?.source_url === 'string' ? props.node.params.source_url as string : '')
// 反推图源：本地素材优先，其次已成功的生成产物（后端按同一顺序解析）
const canReverse = computed(() => !!sourceUrl.value || !!props.job?.outputs?.length)

async function onSourceFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || !props.node) return
  uploading.value = true
  try {
    const uploaded = props.node.type === 'image' ? await uploadAPI.image(file) : await uploadAPI.video(file)
    emit('param', props.node.id, 'source_url', uploaded.url)
  } catch (err) {
    toast.error(err instanceof Error && err.message ? err.message : t('canvas.uploadFailed'))
  } finally { uploading.value = false }
}
</script>

<style scoped src="~/assets/styles/canvas-inspector.css"></style>
