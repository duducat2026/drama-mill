<template>
  <Teleport to="body">
    <div v-if="open" class="ccd-scrim" @click.self="emit('cancel')">
      <div class="ccd-card" role="alertdialog" aria-modal="true" :aria-label="title">
        <span class="ccd-kicker">DANGER ZONE</span>
        <div class="ccd-icon"><Trash2 :size="20" /></div>
        <h2 class="ccd-title">{{ title }}</h2>
        <p class="ccd-message">{{ message }}</p>
        <div class="ccd-actions">
          <button ref="cancelBtn" type="button" class="ccd-btn" :disabled="loading" @click="emit('cancel')">{{ t('canvas.cancel') }}</button>
          <button type="button" class="ccd-btn is-danger" :disabled="loading" @click="emit('confirm')">
            <Loader2 v-if="loading" :size="13" class="ccd-spin" />{{ loading ? t('canvas.deleting') : confirmText }}
          </button>
        </div>
        <p class="ccd-hint">{{ t('canvas.confirmHint') }}</p>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { nextTick, onUnmounted, ref, watch } from 'vue'
import { Loader2, Trash2 } from 'lucide-vue-next'

const props = defineProps<{
  open: boolean
  title: string
  message: string
  confirmText: string
  loading: boolean
}>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()
const { t } = useI18n()
const cancelBtn = ref<HTMLButtonElement>()

function onKeydown(event: KeyboardEvent) {
  if (props.loading) return
  if (event.key === 'Escape') emit('cancel')
  if (event.key === 'Enter') emit('confirm')
}
function lockBody(active: boolean) {
  document.body.style.overflow = active ? 'hidden' : ''
}
// 打开期间挂全局键盘监听并锁定背景滚动，焦点落在取消钮（安全默认）；关闭与卸载对称摘除
watch(() => props.open, async active => {
  const fn = active ? window.addEventListener : window.removeEventListener
  fn('keydown', onKeydown)
  lockBody(active)
  if (active) {
    await nextTick()
    cancelBtn.value?.focus()
  }
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  lockBody(false)
})
</script>

<style scoped src="~/assets/styles/canvas-confirm-dialog.css"></style>