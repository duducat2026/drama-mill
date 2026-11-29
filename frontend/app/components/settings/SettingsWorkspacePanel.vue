<!--
  Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
  Copyright (C) 2026 Drama Mill <52859273@qq.com>
  AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
-->

<!-- 设置中心工作室面板：概览、成员、项目权限说明、用量、共享 AI 与安全审计。 -->
<template>
  <div class="settings-scroll ws-settings">
    <header class="ws-hero">
      <div class="ws-hero-main">
        <p class="ws-eyebrow">WORKSPACE CONTROL · 工作室控制台</p>
        <div class="ws-hero-title-row">
          <span class="ws-hero-mark" :class="currentWorkspace?.type || 'personal'">
            <Building2 v-if="currentWorkspace?.type === 'team'" :size="24" />
            <CircleUserRound v-else :size="24" />
          </span>
          <div>
            <h1>{{ currentWorkspace?.name || '我的工作室' }}</h1>
            <p>{{ currentWorkspace?.type === 'team' ? '团队工作室' : '个人工作室' }} · {{ roleLabel(currentWorkspace?.role) }} · 成员版本 v{{ currentWorkspace?.membershipVersion || 1 }}</p>
          </div>
        </div>
        <p class="ws-hero-desc">在这里管理团队边界、项目授权与资源上限。切换工作室会隔离项目、素材、任务和成本，不合并数据。</p>
      </div>
      <div class="ws-hero-actions">
        <template v-if="!editingName">
          <button v-if="canEditName" type="button" class="btn" @click="startRename"><Pencil :size="14" /> 重命名</button>
          <button type="button" class="btn btn-primary" @click="scrollTo('ws-members')"><Users :size="14" /> 成员与邀请</button>
        </template>
        <form v-else class="ws-rename-form" @submit.prevent="saveName">
          <input v-model.trim="nameDraft" class="input" maxlength="128" required />
          <button type="submit" class="btn btn-primary btn-sm" :disabled="savingName">保存</button>
          <button type="button" class="btn btn-sm" @click="editingName = false">取消</button>
        </form>
      </div>
    </header>

    <div class="ws-stat-grid">
      <article class="ws-stat-card">
        <span><Users :size="15" /> 有效成员</span>
        <strong>{{ memberCount == null ? (isTeam ? '—' : 1) : memberCount }}</strong>
        <small>{{ isTeam ? 'owner / admin / member' : '个人工作室仅你一人' }}</small>
      </article>
      <article class="ws-stat-card">
        <span><FolderKanban :size="15" /> 可访问项目</span>
        <strong>{{ projectCount == null ? '—' : projectCount }}</strong>
        <small>按当前工作室与项目授权过滤</small>
      </article>
      <article class="ws-stat-card">
        <span><HardDrive :size="15" /> 已用存储</span>
        <strong>{{ formatBytes(overviewUsage?.storage.used_bytes) }}</strong>
        <small>预留 {{ formatBytes(overviewUsage?.storage.reserved_bytes) }}</small>
      </article>
      <article class="ws-stat-card">
        <span><Coins :size="15" /> 本月成本</span>
        <strong>¥ {{ (overviewUsage?.monthly_cost.used_cny || 0).toFixed(2) }}</strong>
        <small>{{ overviewUsage?.monthly_cost.month || '当前自然月' }}</small>
      </article>
    </div>

    <WorkspaceUsagePanel @loaded="overviewUsage = $event" />
    <MemberManager v-if="isTeam" @loaded="memberCount = $event" />

    <section class="ws-section card">
      <div class="ws-section-head">
        <div>
          <p class="ws-eyebrow">PERMISSION MODEL</p>
          <h2>权限说明</h2>
          <p class="ws-section-desc">工作室角色决定默认边界，项目授权只作用于单个项目。</p>
        </div>
        <ShieldCheck :size="20" class="ws-section-icon" />
      </div>
      <div class="ws-permission-table">
        <div class="ws-permission-row is-head"><span>能力</span><span>owner / admin</span><span>member</span></div>
        <div class="ws-permission-row"><span>查看项目、任务与产物</span><span>全部项目</span><span>需可查看授权</span></div>
        <div class="ws-permission-row"><span>编辑内容并触发生成</span><span>全部项目</span><span>需可编辑授权</span></div>
        <div class="ws-permission-row"><span>项目设置、分享与归档</span><span>全部项目</span><span>需可管理授权</span></div>
        <div class="ws-permission-row"><span>管理成员、邀请与配额</span><span>可管理</span><span>只读</span></div>
      </div>
      <p class="ws-quiet-note">“可管理”不隐含“可编辑”；移除成员或撤销授权后，下一次请求立即按新权限执行。</p>
    </section>

    <section class="ws-section ws-ai-card">
      <span class="ws-ai-icon"><KeyRound :size="20" /></span>
      <div class="flex-1">
        <p class="ws-eyebrow">SHARED AI SERVICES</p>
        <h2>AI 服务与配额</h2>
        <p>共享配置按工作室隔离，API Key 只写不读；member 仅可查看掩码与连通状态。</p>
      </div>
      <NuxtLink :to="{ path: '/settings', query: { tab: 'ai' } }" class="btn btn-primary">管理 AI 服务 <ArrowRight :size="14" /></NuxtLink>
    </section>

    <WorkspaceOwnerActions v-if="isTeam" :workspace="currentWorkspace" />
    <section v-else class="ws-section ws-security-note">
      <ShieldCheck :size="18" />
      <div><strong>隔离与审计已启用</strong><p>所有业务查询默认限定当前工作室；媒体使用短时签名地址，密钥与邀请 token 不进入日志。</p></div>
    </section>
  </div>
</template>

<script setup>
import { ArrowRight, Building2, CircleUserRound, Coins, FolderKanban, HardDrive, KeyRound, Pencil, ShieldCheck, Users } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { api } from '~/composables/useApi'
import { formatWorkspaceBytes as formatBytes } from '~/composables/useWorkspaceUsage'

const { currentWorkspace, refresh, updateWorkspace } = useWorkspace()
const isTeam = computed(() => currentWorkspace.value?.type === 'team')
const canEditName = computed(() => currentWorkspace.value?.role === 'owner' || currentWorkspace.value?.role === 'admin')
const memberCount = ref(null)
const projectCount = ref(null)
const overviewUsage = ref(null)
const editingName = ref(false)
const savingName = ref(false)
const nameDraft = ref('')
const roleLabels = { owner: '所有者', admin: '管理员', member: '成员' }

function roleLabel(role) { return roleLabels[role] || '成员' }
function scrollTo(id) { document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
function startRename() {
  nameDraft.value = currentWorkspace.value?.name || ''
  editingName.value = true
}
async function saveName() {
  if (!nameDraft.value || savingName.value) return
  savingName.value = true
  try {
    await updateWorkspace({ name: nameDraft.value.trim() })
    editingName.value = false
    toast.success('工作室名称已更新')
  } catch (err) { toast.error(err?.message || '重命名失败') }
  finally { savingName.value = false }
}

onMounted(async () => {
  try { await refresh() } catch { /* 切换器与面板各自展示错误 */ }
  try {
    const stats = await api.get('/dramas/stats')
    projectCount.value = Number(stats?.total || 0)
  } catch { projectCount.value = null }
})
watch(() => currentWorkspace.value?.id, () => { editingName.value = false; projectCount.value = null })
</script>
