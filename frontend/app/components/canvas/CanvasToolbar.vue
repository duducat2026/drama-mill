<template>
  <div class="canvas-toolbar" role="toolbar" :aria-label="t('canvas.inspector')">
    <div class="ct-group">
      <button type="button" class="ct-btn ct-add-text" @click="$emit('add', 'text')"><Type :size="14" />{{ t('canvas.addText') }}</button>
      <button type="button" class="ct-btn" @click="$emit('add', 'image')"><Image :size="14" />{{ t('canvas.addImage') }}</button>
      <button type="button" class="ct-btn" @click="$emit('add', 'video')"><Video :size="14" />{{ t('canvas.addVideo') }}</button>
    </div>
    <span class="ct-divider" />
    <div class="ct-group">
      <button type="button" class="ct-icon" :title="t('canvas.zoomOut')" @click="$emit('zoom-out')"><Minus :size="14" /></button>
      <span class="ct-zoom">{{ Math.round(zoom * 100) }}%</span>
      <button type="button" class="ct-icon" :title="t('canvas.zoomIn')" @click="$emit('zoom-in')"><Plus :size="14" /></button>
      <button type="button" class="ct-btn ct-fit" @click="$emit('fit')"><Scan :size="14" />{{ t('canvas.fit') }}</button>
    </div>
    <div class="ct-stats"><span>{{ nodeCount }} {{ t('canvas.nodes') }}</span><span>{{ edgeCount }} {{ t('canvas.edges') }}</span></div>
  </div>
</template>

<script setup lang="ts">
import { Image, Minus, Plus, Scan, Type, Video } from 'lucide-vue-next'
import type { CanvasNodeType } from '~/types/canvas'

defineProps<{ zoom: number; nodeCount: number; edgeCount: number }>()
defineEmits<{
  add: [type: CanvasNodeType]
  fit: []
  'zoom-in': []
  'zoom-out': []
}>()
const { t } = useI18n()
</script>

<style scoped src="~/assets/styles/canvas-toolbar.css"></style>
