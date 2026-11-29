<!--
  Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
  Copyright (C) 2026 Drama Mill <52859273@qq.com>
  AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
-->

<!-- 项目分享：查看/编辑/管理三能力独立授权，manage 不隐含 edit。 -->
<template>
  <Teleport to="body">
    <div v-if="open" class="overlay" @click.self="emit('close')">
      <div class="dialog ws-share-dialog" role="dialog" aria-modal="true" aria-label="项目分享">
        <div class="dialog-head">
          <span class="ws-share-icon"><Users :size="18" /></span>
          <div class="flex-1">
            <h2 class="dialog-title">项目分享</h2>
            <p class="ws-dialog-sub">{{ drama?.title }} · 仅当前工作室有效成员可授权</p>
          </div>
          <button type="button" class="btn btn-icon btn-sm" aria-label="关闭" @click="emit('close')">×</button>
        </div>

        <div class="dialog-body">
          <div class="ws-share-note">
            <ShieldCheck :size="16" />
            <span>可编辑隐含可查看；可管理只隐含可查看，不会自动获得编辑权。关闭“可查看”并保存即可撤销全部授权。</span>
          </div>
          <p v-if="error" class="ws-error">{{ error }}</p>
          <div v-if="loading" class="ws-loading-row">正在读取成员与授权...</div>

          <div v-if="implicitManagers.length" class="ws-implicit-list">
            <p class="ws-list-label">工作室管理者 · 默认全部权限</p>
            <div v-for="member in implicitManagers" :key="member.user_id" class="ws-implicit-row">
              <span class="ws-avatar">{{ displayName(member).slice(0, 1).toUpperCase() }}</span>
              <div class="ws-member-identity"><strong>{{ displayName(member) }}</strong><small>@{{ member.username }}</small></div>
              <span class="tag tag-accent">{{ roleLabel(member.role) }} · 全部权限</span>
            </div>
          </div>

          <div v-if="eligibleMembers.length" class="ws-grant-list">
            <p class="ws-list-label">项目成员</p>
            <div v-for="member in eligibleMembers" :key="member.user_id" class="ws-grant-row">
              <div class="ws-grant-person">
                <span class="ws-avatar">{{ displayName(member).slice(0, 1).toUpperCase() }}</span>
                <div class="ws-member-identity"><strong>{{ displayName(member) }}</strong><small>@{{ member.username }}</small></div>
              </div>
              <div v-if="drafts[member.user_id]" class="ws-capability-controls">
                <label class="ws-capability">
                  <input v-model="drafts[member.user_id].enabled" type="checkbox" :disabled="busyUserId === member.user_id" />
                  <span>可查看</span>
                </label>
                <label class="ws-capability">
                  <input v-model="drafts[member.user_id].can_edit" type="checkbox" :disabled="!drafts[member.user_id].enabled || busyUserId === member.user_id" />
                  <span>可编辑</span>
                </label>
                <label class="ws-capability">
                  <input v-model="drafts[member.user_id].can_manage" type="checkbox" :disabled="!drafts[member.user_id].enabled || busyUserId === member.user_id" />
                  <span>可管理</span>
                </label>
              </div>
              <button
                type="button"
                class="btn btn-sm"
                :disabled="!drafts[member.user_id] || busyUserId === member.user_id"
                @click="save(member)"
              ><Loader2 v-if="busyUserId === member.user_id" :size="12" class="animate-spin" /> 保存</button>
            </div>
          </div>
          <div v-else-if="!loading" class="ws-empty-inline">暂无可授权的普通成员，请先在工作室设置中邀请成员。</div>
        </div>

        <div class="dialog-foot">
          <span class="ws-dialog-foot-note">权限变更在下一次请求生效</span>
          <button type="button" class="btn" @click="emit('close')">完成</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
import { Loader2, ShieldCheck, Users } from 'lucide-vue-next'
import { toRef } from 'vue'
import { toast } from 'vue-sonner'
import { useProjectGrants } from '~/composables/useProjectGrants'

const props = defineProps({
  open: { type: Boolean, default: false },
  drama: { type: Object, default: null },
})
const emit = defineEmits(['close'])
const dramaId = computed(() => props.open && props.drama?.id ? Number(props.drama.id) : null)
const {
  drafts, loading, error, eligibleMembers, implicitManagers, save: saveGrant,
} = useProjectGrants(dramaId, toRef(props, 'open'))
const busyUserId = ref(null)
const roleLabels = { owner: '所有者', admin: '管理员', member: '成员' }

function displayName(member) { return member?.nickname || member?.username || '未知成员' }
function roleLabel(role) { return roleLabels[role] || role }
async function save(member) {
  busyUserId.value = member.user_id
  try {
    await saveGrant(member.user_id)
    toast.success('项目权限已更新')
  } catch (err) { toast.error(err?.message || '权限保存失败') }
  finally { busyUserId.value = null }
}
function onKeydown(event) { if (event.key === 'Escape') emit('close') }
watch(() => props.open, value => {
  if (value) document.addEventListener('keydown', onKeydown)
  else document.removeEventListener('keydown', onKeydown)
})
onUnmounted(() => document.removeEventListener('keydown', onKeydown))
</script>
