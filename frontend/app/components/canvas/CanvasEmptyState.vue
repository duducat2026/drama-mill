<template>
  <section class="canvas-empty">
    <div class="ce-mark"><Workflow :size="30" :stroke-width="1.3" /></div>
    <span class="ce-kicker">BLANK CANVAS / 001</span>
    <h2>{{ t('canvas.emptyTitle') }}</h2>
    <p>{{ t('canvas.emptyHint') }}</p>
    <div class="ce-actions">
      <button type="button" @click="$emit('add', 'text')"><Type :size="15" />{{ t('canvas.addText') }}</button>
      <button type="button" @click="$emit('add', 'image')"><Image :size="15" />{{ t('canvas.addImage') }}</button>
      <button type="button" @click="$emit('add', 'video')"><Video :size="15" />{{ t('canvas.addVideo') }}</button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { Image, Type, Video, Workflow } from 'lucide-vue-next'
import type { CanvasNodeType } from '~/types/canvas'

defineEmits<{ add: [type: CanvasNodeType] }>()
const { t } = useI18n()
</script>

<style scoped src="~/assets/styles/canvas-empty.css"></style>
