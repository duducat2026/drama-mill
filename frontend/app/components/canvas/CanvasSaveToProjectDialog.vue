<template>
  <Teleport to="body">
    <div v-if="open" class="csd-scrim" @click.self="onCancel">
      <form class="csd-card" role="dialog" aria-modal="true" :aria-label="t('canvas.saveToProjectTitle')" @submit.prevent="save">
        <span class="csd-kicker">ASSET LIBRARY</span>
        <h2 class="csd-title">{{ t('canvas.saveToProjectTitle') }}</h2>
        <p class="csd-message">{{ t('canvas.saveToProjectHint') }}</p>
        <label class="csd-field">
          <span>{{ t('canvas.saveProject') }}</span>
          <select v-model.number="dramaId" :disabled="saving || loadingProjects">
            <option v-if="loadingProjects" :value="0">{{ t('canvas.saveProjectsLoading') }}</option>
            <option v-else-if="!projects.length" :value="0">{{ t('canvas.saveNoProjects') }}</option>
            <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.title }}</option>
          </select>
        </label>
        <div class="csd-field">
          <span>{{ t('canvas.saveType') }}</span>
          <div class="csd-types">
            <button v-for="opt in typeOptions" :key="opt.value" type="button" class="csd-type" :class="{ 'is-active': assetType === opt.value }" :disabled="saving" @click="assetType = opt.value">{{ opt.label }}</button>
          </div>
        </div>
        <label class="csd-field">
          <span>{{ t('canvas.saveName') }}</span>
          <input v-model="name" type="text" maxlength="80" :disabled="saving" required />
        </label>
        <p v-if="error" class="csd-error">{{ error }}</p>
        <div class="csd-actions">
          <button ref="cancelBtn" type="button" class="csd-btn" :disabled="saving" @click="onCancel">{{ t('canvas.cancel') }}</button>
          <button type="submit" class="csd-btn is-primary" :disabled="saving || !dramaId || !name.trim()">
            <Loader2 v-if="saving" :size="13" class="csd-spin" />{{ saving ? t('canvas.savingToProject') : t('canvas.saveToProject') }}
          </button>
        </div>
      </form>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { Loader2 } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { fetchPlaygroundOutput } from '~/api/openApi'
import { characterAPI, dramaAPI, propAPI, sceneAPI, uploadAPI } from '~/composables/useApi'

const props = defineProps<{ open: boolean; contentUrl: string; mimeType: string; defaultName: string }>()
const emit = defineEmits<{ cancel: []; saved: [] }>()
const { t } = useI18n()

const projects = ref<Array<{ id: number; title: string }>>([])
const loadingProjects = ref(false)
const dramaId = ref(0)
const assetType = ref<'character' | 'scene' | 'prop'>('character')
const name = ref('')
const saving = ref(false)
const error = ref('')
const cancelBtn = ref<HTMLButtonElement>()
const typeOptions = computed(() => [
  { value: 'character' as const, label: t('canvas.saveTypeCharacter') },
  { value: 'scene' as const, label: t('canvas.saveTypeScene') },
  { value: 'prop' as const, label: t('canvas.saveTypeProp') },
])

async function loadProjects() {
  loadingProjects.value = true
  error.value = ''
  try {
    const res = await dramaAPI.list({ page: 1, page_size: 100 })
    projects.value = (res.items || []).map((p: any) => ({ id: p.id, title: p.title }))
    if (!projects.value.some(p => p.id === dramaId.value)) dramaId.value = projects.value[0]?.id ?? 0
  } catch (err) {
    error.value = err instanceof Error ? err.message : t('canvas.saveProjectsFailed')
  } finally {
    loadingProjects.value = false
  }
}

function onCancel() {
  if (saving.value) return
  emit('cancel')
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') onCancel()
}
function lockBody(active: boolean) {
  document.body.style.overflow = active ? 'hidden' : ''
}
// 打开期间重置表单、拉项目列表、锁背景滚动并把焦点落在取消钮（安全默认）；关闭与卸载对称摘除；immediate 兼容挂载即打开
watch(() => props.open, async active => {
  const fn = active ? window.addEventListener : window.removeEventListener
  fn('keydown', onKeydown)
  lockBody(active)
  if (active) {
    name.value = props.defaultName
    assetType.value = 'character'
    error.value = ''
    await nextTick()
    cancelBtn.value?.focus()
    await loadProjects()
  }
}, { immediate: true })
onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  lockBody(false)
})

/** 产物 blob 经上传链复制进 uploads 租户目录（独立登记与配额），再建档回写图片路径——画布删除级联清理不影响资产 */
async function save() {
  if (saving.value || !dramaId.value || !name.value.trim()) return
  saving.value = true
  error.value = ''
  try {
    const blob = await fetchPlaygroundOutput(props.contentUrl)
    const ext = props.mimeType.includes('png') ? 'png' : props.mimeType.includes('webp') ? 'webp' : 'jpg'
    const file = new File([blob], `canvas-asset.${ext}`, { type: props.mimeType })
    const uploaded = await uploadAPI.image(file)
    const trimmed = name.value.trim()
    const created = assetType.value === 'scene'
      ? await sceneAPI.create({ drama_id: dramaId.value, location: trimmed })
      : assetType.value === 'prop'
        ? await propAPI.create({ drama_id: dramaId.value, name: trimmed })
        : await characterAPI.create({ drama_id: dramaId.value, name: trimmed })
    const payload = { image_url: uploaded.path, local_path: uploaded.path }
    if (assetType.value === 'scene') await sceneAPI.update(created.id, payload)
    else if (assetType.value === 'prop') await propAPI.update(created.id, payload)
    else await characterAPI.update(created.id, payload)
    toast.success(t('canvas.saveToProjectDone'))
    emit('saved')
  } catch (err) {
    error.value = err instanceof Error ? err.message : t('canvas.saveToProjectFailed')
  } finally {
    saving.value = false
  }
}
</script>

<style scoped src="~/assets/styles/canvas-save-dialog.css"></style>