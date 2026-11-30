<template>
  <div class="canvas-page">
    <header class="cp-hero">
      <div>
        <span class="cp-kicker">{{ t('canvas.kicker') }}</span>
        <h1>{{ t('shell.canvas') }}</h1>
        <p>{{ t('canvas.subtitle') }}</p>
      </div>
      <div class="cp-seal" aria-hidden="true"><Workflow :size="22" :stroke-width="1.5" /></div>
    </header>
    <CanvasWorkspace />
  </div>
</template>

<script setup lang="ts">
import { Workflow } from 'lucide-vue-next'

const { t } = useI18n()
useHead({ title: '在线画布 - Drama Mill' })
</script>

<style scoped src="~/assets/styles/canvas-page.css"></style>
