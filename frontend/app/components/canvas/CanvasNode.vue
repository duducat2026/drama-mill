<template>
  <article
    ref="rootEl"
    class="canvas-node"
    :class="[`is-${node.type}`, { 'is-selected': selected, 'is-dragging': dragging }]"
    :style="{ left: `${displayX}px`, top: `${displayY}px`, width: `${node.width}px`, height: `${node.height}px` }"
    @pointerdown.stop="select"
    @pointermove="onMove"
    @pointerup="finishDrag"
    @pointercancel="finishDrag"
  >
    <header class="cn-head" @pointerdown="startDrag" @dblclick="$emit('select', node.id)">
      <span class="cn-type"><Type v-if="node.type === 'text'" :size="13" /><Image v-else-if="node.type === 'image'" :size="13" /><Video v-else :size="13" />{{ node.type.toUpperCase() }}</span>
      <span class="cn-label">{{ node.label || node.id.slice(-4) }}</span>
      <button type="button" class="cn-delete" :title="t('canvas.deleteNode')" @pointerdown.stop @click.stop="$emit('delete', node.id)"><Trash2 :size="12" /></button>
    </header>

    <textarea v-if="node.type === 'text'" :value="node.text || ''" class="cn-text" maxlength="8000" :placeholder="t('canvas.textContent')" @pointerdown.stop @input="$emit('update', node.id, { text: ($event.target as HTMLTextAreaElement).value })" />

    <div v-else class="cn-generation">
      <div class="cn-status-row">
        <span v-if="job" class="cn-status" :class="`is-${job.status}`">
          <Loader2 v-if="job.status === 'queued' || job.status === 'running'" :size="11" class="cn-spin" />
          <CircleCheck v-else-if="job.status === 'succeeded'" :size="11" />
          <CircleX v-else :size="11" />
          {{ t(`openApi.jobStatus.${job.status}`) }}
        </span>
        <span v-else class="cn-status is-idle">{{ t('canvas.ready') }}</span>
        <Link2 v-if="connected" :size="12" class="cn-link" :title="t('canvas.connected')" />
      </div>
      <!-- 参考图/首尾帧缩略条：在画布上直接看到生成所引用的图片，真实参数优先，教程示例兜底标「示例」 -->
      <div v-if="referenceShots.length" class="cn-refs">
        <figure v-for="shot in referenceShots.slice(0, 4)" :key="`${shot.label}-${shot.url}`" class="cn-ref" :class="{ 'is-example': shot.example }">
          <img :src="mediaUrl(shot.url)" :alt="shot.label" loading="lazy" />
          <figcaption>{{ shot.label }}{{ shot.example ? ` · ${t('canvas.exampleShort')}` : '' }}</figcaption>
        </figure>
        <span v-if="referenceShots.length > 4" class="cn-ref-more">+{{ referenceShots.length - 4 }}</span>
      </div>
      <CanvasNodeOutput v-if="job" :job="job" :stale="stale" :node-name="node.label" />
      <div v-else-if="sourceUrl" class="cn-source">
        <img v-if="node.type === 'image'" :src="mediaUrl(sourceUrl)" :alt="node.label || node.id" />
        <video v-else :src="mediaUrl(sourceUrl)" controls playsinline />
      </div>
      <div v-else-if="exampleUrl" class="cn-source is-example">
        <img v-if="node.type === 'image'" :src="mediaUrl(exampleUrl)" :alt="node.label || node.id" />
        <video v-else :src="mediaUrl(exampleUrl)" :poster="examplePoster ? mediaUrl(examplePoster) : undefined" controls playsinline preload="auto" />
        <span class="cn-example-badge">{{ t('canvas.exampleBadge') }}</span>
      </div>
      <div v-else class="cn-placeholder">
        <p>{{ node.prompt || t('canvas.promptRequired') }}</p>
        <span>{{ node.model || t('canvas.defaultModel') }}</span>
      </div>
    </div>

    <button v-if="!mobile && node.type === 'text'" type="button" class="cn-port is-source" :title="t('canvas.connectHint')" @pointerdown.stop.prevent="$emit('connect-start', node.id)" />
    <button v-else-if="!mobile" type="button" class="cn-port is-target" :title="t('canvas.connectHint')" @pointerdown.stop @pointerup.stop.prevent="$emit('connect-finish', node.id)" />
  </article>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { CircleCheck, CircleX, Image, Link2, Loader2, Trash2, Type, Video } from 'lucide-vue-next'
import type { OpenJob } from '~/api/openApi'
import type { CanvasNode } from '~/types/canvas'
import { mediaUrl } from '~/utils/media-url'

const props = defineProps<{
  node: CanvasNode
  selected: boolean
  mobile: boolean
  zoom: number
  job?: OpenJob
  stale?: boolean
  connected?: boolean
}>()
const emit = defineEmits<{
  select: [id: string]
  update: [id: string, patch: Partial<CanvasNode>]
  move: [id: string, x: number, y: number]
  delete: [id: string]
  'connect-start': [id: string]
  'connect-finish': [id: string]
}>()
const { t } = useI18n()
const rootEl = ref<HTMLElement>()
const drag = ref<{ pointerId: number; clientX: number; clientY: number; x: number; y: number } | null>(null)
const displayX = computed(() => drag.value?.x ?? props.node.x)
const displayY = computed(() => drag.value?.y ?? props.node.y)
const dragging = computed(() => !!drag.value)
const sourceUrl = computed(() => typeof props.node.params?.source_url === 'string' ? props.node.params.source_url as string : '')
// 官方教程示例产物：仅展示，不作为参考图/反推图源；用户自己的 job 产物优先替换
const exampleUrl = computed(() => typeof props.node.params?.example_url === 'string' ? props.node.params.example_url as string : '')
const examplePoster = computed(() => typeof props.node.params?.example_poster === 'string' ? props.node.params.example_poster as string : '')

// 参考图展示：首帧/尾帧/多图参考逐槽位取值，用户自己配置的优先，示例参考仅展示不参与提交
const referenceShots = computed(() => {
  if (props.node.type === 'text') return []
  const params = props.node.params || {}
  const str = (value: unknown) => typeof value === 'string' && value ? value : ''
  const list = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && !!item) : []
  const shots: Array<{ url: string; label: string; example: boolean }> = []
  if (props.node.type === 'video') {
    const first = str(params.first_frame_url) || str(params.example_first_frame_url)
    const last = str(params.last_frame_url) || str(params.example_last_frame_url)
    if (first) shots.push({ url: first, label: t('canvas.firstFrame'), example: !str(params.first_frame_url) })
    if (last) shots.push({ url: last, label: t('canvas.lastFrame'), example: !str(params.last_frame_url) })
  }
  const key = props.node.type === 'image' ? 'reference_images' : 'reference_image_urls'
  const refs = list(params[key])
  const exampleRefs = list(params.example_reference_urls)
  for (const url of refs.length ? refs : exampleRefs) {
    shots.push({ url, label: t('canvas.referenceTag'), example: !refs.length })
  }
  return shots
})

function select() { emit('select', props.node.id) }

function startDrag(event: PointerEvent) {
  if (props.mobile || event.button !== 0) return
  drag.value = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, x: props.node.x, y: props.node.y }
  rootEl.value?.setPointerCapture(event.pointerId)
}
function onMove(event: PointerEvent) {
  if (!drag.value || event.pointerId !== drag.value.pointerId) return
  drag.value.x = Math.max(-1_000_000, Math.min(1_000_000, drag.value.x + (event.clientX - drag.value.clientX) / props.zoom))
  drag.value.y = Math.max(-1_000_000, Math.min(1_000_000, drag.value.y + (event.clientY - drag.value.clientY) / props.zoom))
  drag.value.clientX = event.clientX
  drag.value.clientY = event.clientY
}
function finishDrag(event: PointerEvent) {
  if (!drag.value || event.pointerId !== drag.value.pointerId) return
  const { x, y } = drag.value
  drag.value = null
  rootEl.value?.releasePointerCapture(event.pointerId)
  emit('move', props.node.id, x, y)
}
</script>

<style scoped src="~/assets/styles/canvas-node.css"></style>
