<template>
  <div
    ref="containerEl"
    class="canvas-viewport"
    :class="{ 'is-panning': panning, 'is-connecting': !!connectionSource }"
    @pointerdown="onBackgroundDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @wheel.prevent="onWheel"
  >
    <div class="cv-world" :style="{ transform: `translate(${graph.viewport.x}px, ${graph.viewport.y}px) scale(${graph.viewport.zoom})` }">
      <slot name="edges" />
      <slot />
    </div>
    <div v-if="mobile" class="cv-mobile-note">{{ t('canvas.mobileReadonly') }}</div>
    <div v-else class="cv-hint">{{ t('canvas.connectHint') }}</div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { CanvasGraph, CanvasViewport } from '~/types/canvas'
import { screenToWorld, zoomAround, type Point } from '~/utils/canvas-geometry'

const props = defineProps<{
  graph: CanvasGraph
  mobile: boolean
  connectionSource: string
}>()
const emit = defineEmits<{
  'update-viewport': [viewport: CanvasViewport]
  'clear-selection': []
  'connection-move': [point: Point]
  'connection-cancel': []
}>()
const { t } = useI18n()
const containerEl = ref<HTMLElement>()
const size = ref({ width: 1, height: 1 })
const panning = ref(false)
let pan: { pointerId: number; clientX: number; clientY: number; x: number; y: number } | null = null
let observer: ResizeObserver | null = null

function worldPoint(event: PointerEvent | WheelEvent): Point {
  const rect = containerEl.value!.getBoundingClientRect()
  return screenToWorld(event.clientX, event.clientY, rect, props.graph.viewport)
}
function onBackgroundDown(event: PointerEvent) {
  if (event.button !== 0) return
  if (props.connectionSource) emit('connection-cancel')
  emit('clear-selection')
  pan = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, ...props.graph.viewport }
  panning.value = true
  containerEl.value?.setPointerCapture(event.pointerId)
}
function onPointerMove(event: PointerEvent) {
  if (props.connectionSource) emit('connection-move', worldPoint(event))
  if (!pan || event.pointerId !== pan.pointerId) return
  emit('update-viewport', {
    zoom: pan.zoom,
    x: Math.max(-1_000_000, Math.min(1_000_000, pan.x + event.clientX - pan.clientX)),
    y: Math.max(-1_000_000, Math.min(1_000_000, pan.y + event.clientY - pan.clientY)),
  })
}
function onPointerUp(event: PointerEvent) {
  if (!pan || event.pointerId !== pan.pointerId) return
  pan = null
  panning.value = false
  containerEl.value?.releasePointerCapture(event.pointerId)
}
function onWheel(event: WheelEvent) {
  if (props.mobile) return
  const rect = containerEl.value!.getBoundingClientRect()
  const anchor = { x: event.clientX - rect.left, y: event.clientY - rect.top }
  emit('update-viewport', zoomAround(props.graph.viewport, props.graph.viewport.zoom * (event.deltaY > 0 ? 0.92 : 1.08), anchor))
}
function measure() {
  const rect = containerEl.value?.getBoundingClientRect()
  if (rect) size.value = { width: rect.width, height: rect.height }
}
// ResizeObserver 回调晚于布局变更；外部 fit 前先同步重测，避免拿到视口切换前的旧尺寸
function measureNow() {
  measure()
  return size.value
}
function zoomBy(factor: number) {
  emit('update-viewport', zoomAround(props.graph.viewport, props.graph.viewport.zoom * factor, { x: size.value.width / 2, y: size.value.height / 2 }))
}
function center(): Point {
  return {
    x: (size.value.width / 2 - props.graph.viewport.x) / props.graph.viewport.zoom,
    y: (size.value.height / 2 - props.graph.viewport.y) / props.graph.viewport.zoom,
  }
}
onMounted(() => {
  measure()
  observer = new ResizeObserver(measure)
  if (containerEl.value) observer.observe(containerEl.value)
})
onBeforeUnmount(() => observer?.disconnect())
defineExpose({ zoomBy, center, size, measureNow })
</script>

<style scoped src="~/assets/styles/canvas-viewport.css"></style>
