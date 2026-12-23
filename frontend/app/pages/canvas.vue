<template>
  <div class="canvas-page" :class="{ 'is-editor': !managing }">
    <header class="cp-hero" :class="{ 'is-compact': !managing }">
      <div v-if="managing">
        <span class="cp-kicker">{{ t('canvas.kicker') }}</span>
        <h1>{{ t('shell.canvas') }}</h1>
        <p>{{ t('canvas.subtitle') }}</p>
      </div>
      <!-- 编辑器态隐藏大标题区，只留一行紧凑头部，把垂直空间还给画布面板 -->
      <span v-else class="cp-compact-title">{{ t('shell.canvas') }}</span>
      <div class="cp-side">
        <nav class="cp-view-toggle" aria-label="Canvas views">
          <button type="button" :class="{ 'is-active': !managing }" @click="switchView(false)">{{ t('canvas.editorView') }}</button>
          <button type="button" :class="{ 'is-active': managing }" @click="switchView(true)">{{ t('canvas.manage') }}</button>
        </nav>
        <div v-if="managing" class="cp-seal" aria-hidden="true"><Workflow :size="22" :stroke-width="1.5" /></div>
      </div>
    </header>
    <CanvasManager v-if="managing" :tutorial-busy="tutorialBusy" @open="openCanvas" @tutorial="openTutorial" />
    <CanvasWorkspace v-else />
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { toast } from 'vue-sonner'
import { Workflow } from 'lucide-vue-next'
import { CANVAS_SESSION_KEY } from '~/composables/useCanvasDocument'
import { canvasAPI } from '~/api/canvas'
import { sampleCanvasGraph, sampleTexts } from '~/utils/canvas-sample'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const managing = computed(() => route.query.view !== 'editor')
const tutorialBusy = ref(false)
useHead({ title: '在线画布 - Drama Mill' })

function switchView(manage: boolean) {
  // 默认落地画布管理；编辑器需显式 ?view=editor，保证从导航/分享链接进入先看到管理页
  void router.replace({ query: manage ? {} : { view: 'editor' } })
}
function openCanvas(id: string) {
  // 先写入会话记忆再切回编辑器，CanvasWorkspace 重新初始化时会打开该画布
  try { sessionStorage.setItem(CANVAS_SESSION_KEY, id) } catch { /* 隐私模式下退回默认画布 */ }
  switchView(false)
}
// 官方教程：服务端幂等初始化——首次建一份自己的副本，之后始终打开同一份，可自由编辑
async function openTutorial() {
  if (tutorialBusy.value) return
  tutorialBusy.value = true
  try {
    const detail = await canvasAPI.openTutorial(t('canvas.sampleTitle'), sampleCanvasGraph(sampleTexts(t)))
    openCanvas(detail.id)
  } catch (err) {
    toast.error(err instanceof Error && err.message ? err.message : t('canvas.createFailed'))
  } finally { tutorialBusy.value = false }
}
</script>

<style scoped src="~/assets/styles/canvas-page.css"></style>
