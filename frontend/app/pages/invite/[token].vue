<!--
  Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
  Copyright (C) 2026 Drama Mill <52859273@qq.com>
  AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
-->

<!-- 邀请落地页：登录后预览并确认加入，接受成功后换签 token 进入工作室设置。 -->
<template>
  <main class="ws-invite-page">
    <div class="ws-invite-ambient" aria-hidden="true"></div>
    <section class="ws-invite-card">
      <header class="ws-invite-brand">
        <span class="ws-invite-logo">剧</span>
        <div><strong>Drama Mill</strong><small>WORKSPACE INVITATION</small></div>
      </header>

      <div v-if="loading" class="ws-invite-state">
        <Loader2 :size="24" class="animate-spin" />
        <h1>正在核验邀请</h1>
        <p>请稍候，我们正在确认链接状态与目标工作室。</p>
      </div>
      <div v-else-if="error" class="ws-invite-state is-error">
        <TriangleAlert :size="26" />
        <h1>邀请无法使用</h1>
        <p>{{ error }}</p>
        <NuxtLink to="/" class="btn">返回项目启动台</NuxtLink>
      </div>
      <template v-else-if="preview">
        <div class="ws-invite-workspace-mark"><Building2 :size="28" /></div>
        <p class="ws-eyebrow">YOU'RE INVITED</p>
        <h1>加入「{{ preview.workspace_name }}」</h1>
        <p class="ws-invite-lead">你将作为 <b>{{ roleLabel(preview.role) }}</b> 加入团队工作室。加入后即可访问被授权的项目，共享 AI 配置仅显示掩码。</p>
        <div class="ws-invite-facts">
          <div><span>邀请角色</span><strong>{{ roleLabel(preview.role) }}</strong></div>
          <div><span>有效期至</span><strong>{{ formatDate(preview.expires_at) }}</strong></div>
          <div v-if="preview.username"><span>指定账号</span><strong>@{{ preview.username }}</strong></div>
        </div>
        <button type="button" class="btn btn-primary ws-accept-btn" :disabled="accepting" @click="accept">
          <Loader2 v-if="accepting" :size="15" class="animate-spin" />
          {{ accepting ? '正在加入...' : '确认加入工作室' }}
        </button>
        <p class="ws-invite-foot">接受即表示你同意遵守该工作室的项目权限与资源配额。</p>
      </template>
      <div v-else class="ws-invite-state">
        <KeyRound :size="26" />
        <h1>登录后接受邀请</h1>
        <p>为保护团队边界，需要先验证你的账号身份。</p>
        <NuxtLink :to="loginPath" class="btn btn-primary">登录并继续</NuxtLink>
      </div>
    </section>
  </main>
</template>

<script setup>
import { Building2, KeyRound, Loader2, TriangleAlert } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { workspaceInviteAPI } from '~/api/workspace'

definePageMeta({ layout: false })
const route = useRoute()
const { isLoggedIn } = useAuth()
const { applySession } = useWorkspace()
const preview = ref(null)
const loading = ref(true)
const accepting = ref(false)
const error = ref('')
const token = computed(() => String(route.params.token || ''))
const loginPath = computed(() => `/login?redirect=${encodeURIComponent(`/invite/${token.value}`)}`)
const roleLabels = { owner: '所有者', admin: '管理员', member: '成员' }

function roleLabel(role) { return roleLabels[role] || '成员' }
function formatDate(value) { return value ? new Date(value).toLocaleString('zh-CN') : '-' }
async function load() {
  if (!token.value) { error.value = '邀请链接缺少 token'; loading.value = false; return }
  if (!isLoggedIn.value) { loading.value = false; return }
  try {
    preview.value = await workspaceInviteAPI.preview(token.value)
  } catch (err) {
    error.value = err?.message || '邀请不存在或已失效'
  } finally {
    loading.value = false
  }
}
async function accept() {
  if (accepting.value) return
  accepting.value = true
  try {
    const result = await workspaceInviteAPI.accept(token.value)
    applySession(result)
    toast.success(result.already_member ? '你已是该工作室成员' : '已成功加入工作室')
    await navigateTo('/settings?tab=workspace')
  } catch (err) {
    error.value = err?.message || '接受邀请失败'
  } finally {
    accepting.value = false
  }
}

onMounted(load)
</script>
