<!--
  Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
  Copyright (C) 2026 Drama Mill <52859273@qq.com>
  AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
-->

<!-- Owner 高风险操作：转让需密码 + 工作室名，解散需二次文本确认。 -->
<template>
  <section class="ws-section ws-danger-card">
    <div class="ws-section-head">
      <div>
        <p class="ws-eyebrow">SECURITY & AUDIT</p>
        <h2>安全与审计</h2>
        <p class="ws-section-desc">成员、邀请、授权、配额和所有权变更均记录操作者；日志不保存密钥或邀请 token。</p>
      </div>
      <span class="tag">成员版本 v{{ workspace.membershipVersion }}</span>
    </div>
    <div v-if="isOwner" class="ws-danger-actions">
      <button type="button" class="btn" @click="openMode('transfer')">转让所有者</button>
      <button type="button" class="btn btn-danger" @click="openMode('disband')">解散工作室</button>
    </div>
    <p v-else class="ws-quiet-note">仅所有者可转让或解散工作室；权限变化会在下一次请求立即生效。</p>

    <Teleport to="body">
      <div v-if="mode" class="overlay" @click.self="closeMode">
        <form class="dialog ws-owner-dialog" role="alertdialog" aria-modal="true" @submit.prevent="submit">
          <div class="dialog-head">
            <TriangleAlert :size="19" class="ws-danger-icon" />
            <div>
              <h2 class="dialog-title">{{ mode === 'transfer' ? '转让工作室所有者' : '解散团队工作室' }}</h2>
              <p class="ws-dialog-sub">{{ mode === 'transfer' ? '转让后你将降为管理员。' : '解散后全体成员将失去访问权限，此操作不可恢复。' }}</p>
            </div>
          </div>
          <div class="dialog-body ws-owner-form">
            <label v-if="mode === 'transfer'">
              <span>新所有者</span>
              <select v-model="targetUserId" class="input" required>
                <option value="">请选择团队成员</option>
                <option v-for="member in targets" :key="member.user_id" :value="member.user_id">
                  {{ member.nickname || member.username }}（{{ member.username }}）
                </option>
              </select>
            </label>
            <label>
              <span>当前密码</span>
              <input v-model="password" class="input" type="password" autocomplete="current-password" required />
            </label>
            <label>
              <span>输入工作室名称「{{ workspace.name }}」确认</span>
              <input v-model="workspaceName" class="input" autocomplete="off" required />
            </label>
            <p v-if="error" class="ws-error">{{ error }}</p>
          </div>
          <div class="dialog-foot">
            <button type="button" class="btn" :disabled="submitting" @click="closeMode">取消</button>
            <button type="submit" class="btn btn-danger" :disabled="submitting || (mode === 'transfer' && !targetUserId)">
              <Loader2 v-if="submitting" :size="13" class="animate-spin" />
              {{ mode === 'transfer' ? '确认转让' : '确认解散' }}
            </button>
          </div>
        </form>
      </div>
    </Teleport>
  </section>
</template>

<script setup>
import { Loader2, TriangleAlert } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { workspaceAPI, workspaceMemberAPI } from '~/api/workspace'

const props = defineProps({ workspace: { type: Object, required: true } })
const mode = ref(null)
const targets = ref([])
const targetUserId = ref('')
const password = ref('')
const workspaceName = ref('')
const submitting = ref(false)
const error = ref('')
const { replaceToken } = useAuth()
const isOwner = computed(() => props.workspace.type === 'team' && props.workspace.role === 'owner')

function openMode(next) {
  mode.value = next
  error.value = ''
  password.value = ''
  workspaceName.value = ''
  targetUserId.value = ''
}
function closeMode() { if (!submitting.value) mode.value = null }

async function loadTargets() {
  if (!isOwner.value) return
  try {
    const data = await workspaceMemberAPI.list()
    targets.value = (data.items || []).filter(member => member.status === 'active' && member.role !== 'owner')
  } catch { /* 列表失败不阻塞安全说明展示 */ }
}
watch(isOwner, value => { if (value) loadTargets() }, { immediate: true })

async function submit() {
  if (submitting.value || workspaceName.value.trim() !== props.workspace.name) {
    if (workspaceName.value.trim() !== props.workspace.name) error.value = '工作室名称不匹配'
    return
  }
  submitting.value = true
  error.value = ''
  try {
    const result = mode.value === 'transfer'
      ? await workspaceAPI.transferOwner(Number(targetUserId.value), password.value, workspaceName.value.trim())
      : await workspaceAPI.disband(password.value, workspaceName.value.trim())
    replaceToken(result.token)
    toast.success(mode.value === 'transfer' ? '所有者已转让' : '工作室已解散')
    if (typeof window !== 'undefined') window.location.reload()
  } catch (err) {
    error.value = err?.message || '操作失败'
    submitting.value = false
  }
}
</script>
