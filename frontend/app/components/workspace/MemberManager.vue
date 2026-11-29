<!--
  Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
  Copyright (C) 2026 Drama Mill <52859273@qq.com>
  AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
-->

<!-- 团队成员、角色与一次性邀请链接；member 只读，owner/admin 可管理。 -->
<template>
  <section class="ws-section card" id="ws-members">
    <div class="ws-section-head">
      <div>
        <p class="ws-eyebrow">PEOPLE & INVITES</p>
        <h2>成员与邀请 <span class="tag">{{ activeMembers.length }}</span></h2>
        <p class="ws-section-desc">角色变更与成员移除实时生效；项目权限需在项目卡片中单独授予。</p>
      </div>
      <button type="button" class="btn btn-sm" :disabled="loading" @click="load">
        <Loader2 v-if="loading" :size="13" class="animate-spin" /> 刷新
      </button>
    </div>

    <p v-if="error" class="ws-error">{{ error }}</p>
    <div v-if="loading && !activeMembers.length" class="ws-loading-row">正在读取成员...</div>
    <div v-else class="ws-member-list">
      <div v-for="member in activeMembers" :key="member.user_id" class="ws-member-row">
        <span class="ws-avatar">{{ displayName(member).slice(0, 1).toUpperCase() }}</span>
        <div class="ws-member-identity">
          <strong>{{ displayName(member) }}</strong>
          <small>@{{ member.username }}</small>
        </div>
        <span class="ws-member-joined">加入于 {{ formatDate(member.created_at) }}</span>
        <select
          v-if="canManage && member.role !== 'owner' && member.user_id !== userId"
          class="input ws-role-select"
          :value="member.role"
          :disabled="busyUserId === member.user_id"
          @change="onRoleChange($event, member)"
        >
          <option value="admin">管理员</option>
          <option value="member">成员</option>
        </select>
        <span v-else class="tag" :class="roleClass(member.role)">{{ roleLabel(member.role) }}</span>
        <button
          v-if="canManage && member.role !== 'owner' && member.user_id !== userId"
          type="button"
          class="btn btn-icon btn-sm ws-remove-member"
          title="移除成员"
          :disabled="busyUserId === member.user_id"
          @click="memberToRemove = member"
        ><Trash2 :size="14" /></button>
      </div>
    </div>

    <template v-if="canManage">
      <form class="ws-invite-form" @submit.prevent="submitInvite">
        <div class="ws-invite-heading">
          <h3>邀请加入</h3>
          <span>支持邮箱或用户名 · 链接 7 天有效</span>
        </div>
        <div class="ws-invite-fields">
          <input v-model.trim="invite.target" class="input" placeholder="邮箱或用户名" required />
          <select v-model="invite.role" class="input ws-invite-role">
            <option value="member">成员</option>
            <option value="admin">管理员</option>
          </select>
          <button type="submit" class="btn btn-primary" :disabled="inviting || !invite.target">
            <Loader2 v-if="inviting" :size="13" class="animate-spin" /> 生成邀请
          </button>
        </div>
      </form>

      <div v-if="createdInvite" class="ws-invite-link-card">
        <div class="ws-invite-link-head">
          <strong><KeyRound :size="14" /> 一次性邀请链接</strong>
          <button type="button" class="btn btn-sm" @click="copyInvite">复制</button>
        </div>
        <input ref="inviteInput" :value="inviteUrl" class="input mono" readonly @focus="$event.target.select()" />
        <p>密钥仅展示一次。关闭后将无法再次查看，请先复制并发送给受邀人。</p>
      </div>

      <div v-if="invites.length" class="ws-invite-history">
        <h3>邀请记录</h3>
        <div v-for="item in invites.slice().reverse()" :key="item.id" class="ws-invite-row">
          <div>
            <strong>{{ item.username || item.email || '开放邀请' }}</strong>
            <small>{{ roleLabel(item.role) }} · 到期 {{ formatDate(item.expires_at) }}</small>
          </div>
          <span class="tag" :class="inviteStatusClass(item)">{{ inviteStatus(item) }}</span>
          <button
            v-if="inviteStatus(item) === '待接受'"
            type="button"
            class="btn btn-sm"
            :disabled="inviteBusyId === item.id"
            @click="revoke(item)"
          >撤销</button>
        </div>
      </div>
    </template>

    <ConfirmDialog
      :open="!!memberToRemove"
      title="移除工作室成员"
      :message="`确定移除「${displayName(memberToRemove || {})}」？其项目授权将立即撤销。`"
      confirm-text="移除"
      :loading="busyUserId === memberToRemove?.user_id"
      @confirm="remove"
      @cancel="memberToRemove = null"
    />
  </section>
</template>

<script setup>
import { KeyRound, Loader2, Trash2 } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { useWorkspaceMembers } from '~/composables/useWorkspaceMembers'

const emit = defineEmits(['loaded'])
const { user } = useAuth()
const { currentWorkspace } = useWorkspace()
const userId = computed(() => user.value?.id)
const {
  members, invites, loading, error, canManage, refresh,
  updateRole, removeMember, createInvite, revokeInvite,
} = useWorkspaceMembers()
const activeMembers = computed(() => members.value.filter(member => member.status === 'active'))
const invite = reactive({ target: '', role: 'member' })
const createdInvite = ref(null)
const inviteInput = ref(null)
const inviting = ref(false)
const busyUserId = ref(null)
const inviteBusyId = ref(null)
const memberToRemove = ref(null)
const inviteUrl = computed(() => createdInvite.value ? `${window.location.origin}/invite/${createdInvite.value.token}` : '')
const roleLabels = { owner: '所有者', admin: '管理员', member: '成员' }

function roleLabel(role) { return roleLabels[role] || role }
function roleClass(role) { return role === 'owner' ? 'tag-accent' : role === 'admin' ? 'tag-info' : '' }
function displayName(member) { return member?.nickname || member?.username || '未知成员' }
function formatDate(value) { return value ? new Date(value).toLocaleDateString('zh-CN') : '-' }
function inviteStatus(item) {
  if (item.accepted_at) return '已接受'
  if (item.revoked_at) return '已撤销'
  return new Date(item.expires_at).getTime() > Date.now() ? '待接受' : '已过期'
}
function inviteStatusClass(item) {
  const status = inviteStatus(item)
  return status === '待接受' ? 'tag-info' : status === '已接受' ? 'tag-success' : ''
}

async function load() {
  try {
    await refresh()
    emit('loaded', activeMembers.value.length)
  } catch (err) { toast.error(err?.message || '成员加载失败') }
}
async function onRoleChange(event, member) {
  busyUserId.value = member.user_id
  try {
    await updateRole(member.user_id, event.target.value)
    toast.success('成员角色已更新')
  } catch (err) { toast.error(err?.message || '角色更新失败') }
  finally { busyUserId.value = null }
}
async function remove() {
  if (!memberToRemove.value) return
  busyUserId.value = memberToRemove.value.user_id
  try {
    await removeMember(busyUserId.value)
    toast.success('成员已移除，项目授权已撤销')
    memberToRemove.value = null
  } catch (err) { toast.error(err?.message || '移除失败') }
  finally { busyUserId.value = null }
}
async function submitInvite() {
  if (!invite.target || inviting.value) return
  inviting.value = true
  try {
    const target = invite.target.trim()
    createdInvite.value = await createInvite({
      ...(target.includes('@') ? { email: target } : { username: target }),
      role: invite.role,
    })
    invite.target = ''
    toast.success('邀请已创建，请复制一次性链接')
  } catch (err) { toast.error(err?.message || '邀请创建失败') }
  finally { inviting.value = false }
}
async function copyInvite() {
  try {
    await navigator.clipboard.writeText(inviteUrl.value)
    toast.success('邀请链接已复制')
  } catch {
    inviteInput.value?.focus()
    inviteInput.value?.select()
    document.execCommand('copy')
  }
}
async function revoke(item) {
  inviteBusyId.value = item.id
  try {
    await revokeInvite(item.id)
    if (createdInvite.value?.id === item.id) createdInvite.value = null
    toast.success('邀请已撤销')
  } catch (err) { toast.error(err?.message || '撤销失败') }
  finally { inviteBusyId.value = null }
}

watch(() => currentWorkspace.value?.id, load, { immediate: true })
</script>
