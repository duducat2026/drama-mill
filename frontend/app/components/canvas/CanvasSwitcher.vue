<template>
  <section class="canvas-switcher" aria-label="Canvas documents">
    <div class="cs-title-row">
      <div>
        <span class="cs-kicker">CANVAS / {{ String(canvases.length).padStart(2, '0') }}</span>
        <button v-if="!renaming" type="button" class="cs-title" :title="t('canvas.rename')" @click="beginRename">
          {{ title || t('canvas.defaultTitle') }}
          <Pencil :size="12" />
        </button>
        <input v-else ref="nameInput" v-model="draft" class="cs-name-input" maxlength="80" :placeholder="t('canvas.namePlaceholder')" @keydown.enter="submitRename" @keydown.esc="renaming = false" @blur="submitRename" />
      </div>
      <div class="cs-actions">
        <button type="button" class="cs-icon-btn" :disabled="loading" :title="t('canvas.newCanvas')" @click="$emit('create')"><Plus :size="15" /></button>
        <button type="button" class="cs-icon-btn" :disabled="loading || !currentId" :title="t('canvas.delete')" @click="remove"><Trash2 :size="14" /></button>
      </div>
    </div>
    <div class="cs-meta">
      <select :value="currentId" :disabled="loading" aria-label="Canvas list" @change="$emit('open', ($event.target as HTMLSelectElement).value)">
        <option v-for="item in canvases" :key="item.id" :value="item.id">{{ item.title }} · R{{ item.revision }}</option>
      </select>
      <span class="cs-save" :class="{ 'is-dirty': dirty, 'is-conflict': conflict }"><span />{{ saveLabel }}</span>
    </div>
    <div v-if="error" class="cs-error">
      <span>{{ error }}</span>
      <button v-if="conflict" type="button" @click="$emit('reload')">{{ t('canvas.reload') }}</button>
    </div>
    <CanvasConfirmDialog
      :open="confirming"
      :title="t('canvas.deleteDialogTitle')"
      :message="t('canvas.deleteDialogMessage', { title: title || t('canvas.defaultTitle') })"
      :confirm-text="t('canvas.deleteAction')"
      :loading="loading"
      @confirm="confirming = false; emit('remove')"
      @cancel="confirming = false"
    />
  </section>
</template>

<script setup lang="ts">
import { nextTick } from 'vue'
import { Pencil, Plus, Trash2 } from 'lucide-vue-next'
import type { CanvasSummary } from '~/types/canvas'

const props = defineProps<{
  canvases: CanvasSummary[]
  currentId: string
  title: string
  saveLabel: string
  dirty: boolean
  conflict: boolean
  loading: boolean
  error: string
}>()
const emit = defineEmits<{
  open: [id: string]
  create: []
  rename: [title: string]
  remove: []
  reload: []
}>()
const { t } = useI18n()
const renaming = ref(false)
const confirming = ref(false)
const draft = ref('')
const nameInput = ref<HTMLInputElement>()

async function beginRename() {
  draft.value = props.title
  renaming.value = true
  await nextTick()
  nameInput.value?.focus()
  nameInput.value?.select()
}
async function submitRename() {
  if (!renaming.value) return
  renaming.value = false
  if (draft.value.trim() && draft.value.trim() !== props.title) emit('rename', draft.value)
}
// 删除当前画布：画布风格确认浮层替代原生 confirm，确认后才向父层发 remove
function remove() {
  confirming.value = true
}
</script>

<style scoped src="~/assets/styles/canvas-switcher.css"></style>
