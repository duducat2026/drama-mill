<!--
  Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
  Copyright (C) 2026 Drama Mill <52859273@qq.com>
  AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
-->

<!-- 顶栏工作室切换器：个人/团队单层切换，创建后立即换签 token 并刷新页面。 -->
<template>
  <div ref="root" class="ws-switcher">
    <button
      type="button"
      class="ws-switcher-trigger"
      :aria-expanded="open"
      aria-label="切换工作室"
      @click="open = !open"
    >
      <span class="ws-switcher-mark" :class="currentWorkspace?.type || 'personal'">
        <Building2 v-if="currentWorkspace?.type === 'team'" :size="15" :stroke-width="1.8" />
        <CircleUserRound v-else :size="15" :stroke-width="1.8" />
      </span>
      <span class="ws-switcher-copy">
        <strong>{{ currentWorkspace?.name || '我的工作室' }}</strong>
        <small>{{ roleLabel(currentWorkspace?.role) }} · {{ currentWorkspace?.type === 'team' ? '团队' : '个人' }}</small>
      </span>
      <ChevronDown :size="13" :stroke-width="2" :class="{ rotated: open }" />
    </button>

    <div v-if="open" class="ws-switcher-popover" role="menu" aria-label="工作室列表">
      <div class="ws-popover-kicker">WORKSPACE</div>
      <button
        v-for="workspace in workspaces"
        :key="workspace.id"
        type="button"
        class="ws-workspace-option"
        :class="{ active: workspace.id === currentWorkspace?.id }"
        role="menuitem"
        @click="select(workspace)"
      >
        <span class="ws-option-mark" :class="workspace.type">
          <Building2 v-if="workspace.type === 'team'" :size="15" />
          <CircleUserRound v-else :size="15" />
        </span>
        <span class="ws-option-copy">
          <strong>{{ workspace.name }}</strong>
          <small>{{ roleLabel(workspace.role) }} · {{ workspace.type === 'team' ? '团队工作室' : '个人工作室' }}</small>
        </span>
        <Check v-if="workspace.id === currentWorkspace?.id" :size="15" class="ws-option-check" />
        <Loader2 v-else-if="switchingId === workspace.id" :size="14" class="animate-spin" />
      </button>

      <div v-if="enabled" class="ws-create-area">
        <button v-if="!creating" type="button" class="ws-create-trigger" @click="startCreate">
          <Plus :size="14" /> 新建团队工作室
        </button>
        <form v-else class="ws-create-form" @submit.prevent="submitCreate">
          <label for="workspace-name">工作室名称</label>
          <input id="workspace-name" ref="nameInput" v-model.trim="newName" class="input" maxlength="128" placeholder="例如：星火短剧工作室" />
          <div class="ws-create-actions">
            <button type="button" class="btn btn-sm" @click="creating = false">取消</button>
            <button type="submit" class="btn btn-sm btn-primary" :disabled="creatingBusy || !newName">
              <Loader2 v-if="creatingBusy" :size="12" class="animate-spin" /> 创建并进入
            </button>
          </div>
        </form>
      </div>

      <NuxtLink to="/settings?tab=workspace" class="ws-manage-link" @click="open = false">
        <Settings2 :size="14" /> 管理当前工作室
      </NuxtLink>
      <p v-if="loadError" class="ws-inline-error">{{ loadError }}</p>
    </div>
  </div>
</template>

<script setup>
import { Building2, Check, ChevronDown, CircleUserRound, Loader2, Plus, Settings2 } from 'lucide-vue-next'
import { toast } from 'vue-sonner'

const root = ref(null)
const nameInput = ref(null)
const open = ref(false)
const creating = ref(false)
const creatingBusy = ref(false)
const switchingId = ref(null)
const newName = ref('')
const loadError = ref('')
const { workspaces, currentWorkspace, enabled, refresh, createWorkspace, switchWorkspace } = useWorkspace()

const roleLabels = { owner: '所有者', admin: '管理员', member: '成员' }
function roleLabel(role) { return roleLabels[role] || '成员' }

function close() { open.value = false }
function onDocumentClick(event) { if (!root.value?.contains(event.target)) close() }
function onKeydown(event) { if (event.key === 'Escape') close() }
watch(open, value => {
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onKeydown)
  if (!value) document.removeEventListener('click', onDocumentClick)
  if (!value) document.removeEventListener('keydown', onKeydown)
})
watch(creating, value => { if (value) nextTick(() => nameInput.value?.focus()) })
onUnmounted(() => {
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('keydown', onKeydown)
})

onMounted(async () => {
  try { await refresh() } catch (err) { loadError.value = err?.message || '工作室列表加载失败' }
})

function startCreate() {
  creating.value = true
  newName.value = ''
}
async function submitCreate() {
  if (!newName.value || creatingBusy.value) return
  creatingBusy.value = true
  try {
    await createWorkspace(newName.value)
    toast.success('团队工作室已创建')
  } catch (err) {
    creatingBusy.value = false
    toast.error(err?.message || '创建工作室失败')
  }
}
async function select(workspace) {
  if (switchingId.value || workspace.id === currentWorkspace.value?.id) { close(); return }
  switchingId.value = workspace.id
  try {
    await switchWorkspace(workspace.id)
    toast.success(`已切换到「${workspace.name}」`)
  } catch (err) {
    switchingId.value = null
    toast.error(err?.message || '切换工作室失败')
  }
}
</script>
