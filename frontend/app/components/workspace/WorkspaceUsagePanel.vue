<!--
  Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
  Copyright (C) 2026 Drama Mill <52859273@qq.com>
  AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
-->

<!-- 工作室用量：存储与月度预算双轨展示，owner/admin 可调整团队上限。 -->
<template>
  <section class="ws-section card" id="ws-usage">
    <div class="ws-section-head">
      <div>
        <p class="ws-eyebrow">USAGE & LIMITS</p>
        <h2>用量与配额</h2>
        <p class="ws-section-desc">已用与在途预留合并计算；达到上限后拒绝新的超额任务。</p>
      </div>
      <button type="button" class="btn btn-sm" :disabled="loading" @click="load">
        <Loader2 v-if="loading" :size="13" class="animate-spin" /> 刷新
      </button>
    </div>

    <p v-if="error" class="ws-error">{{ error }}</p>
    <p v-else-if="loaded && !enabled" class="ws-quiet-note">当前部署尚未启用团队工作室；个人项目仍按原有隔离方式运行。</p>
    <div v-if="usage" class="ws-usage-grid">
      <article class="ws-meter-card" :class="{ blocked: usage.storage.blocked }">
        <div class="ws-meter-head">
          <span><HardDrive :size="15" /> 存储空间</span>
          <b>{{ usage.storage.percent }}%</b>
        </div>
        <div class="ws-meter-value">{{ formatBytes(usage.storage.used_bytes) }}</div>
        <p class="ws-meter-caption">已用 · 预留 {{ formatBytes(usage.storage.reserved_bytes) }}</p>
        <div class="progress"><i :style="{ width: `${Math.min(100, Math.max(0, usage.storage.percent))}%` }"></i></div>
        <div class="ws-meter-foot">
          <span>生效配额 {{ formatBytes(usage.storage.quota_bytes) }}</span>
          <span v-if="usage.storage.blocked" class="tag tag-error">已阻断新生成</span>
          <span v-else class="tag tag-success">可用</span>
        </div>
      </article>

      <article class="ws-meter-card" :class="{ blocked: usage.monthly_cost.blocked }">
        <div class="ws-meter-head">
          <span><Coins :size="15" /> 月度成本</span>
          <b>{{ usage.monthly_cost.percent }}%</b>
        </div>
        <div class="ws-meter-value">¥ {{ usage.monthly_cost.used_cny.toFixed(2) }}</div>
        <p class="ws-meter-caption">{{ usage.monthly_cost.month }} · 预留 ¥ {{ usage.monthly_cost.reserved_cny.toFixed(2) }}</p>
        <div class="progress"><i :style="{ width: `${Math.min(100, Math.max(0, usage.monthly_cost.percent))}%` }"></i></div>
        <div class="ws-meter-foot">
          <span>{{ usage.monthly_cost.budget_cny == null ? '未设置上限' : `上限 ¥ ${usage.monthly_cost.budget_cny.toFixed(2)}` }}</span>
          <span v-if="usage.monthly_cost.blocked" class="tag tag-error">已阻断新生成</span>
          <span v-else class="tag tag-success">可用</span>
        </div>
      </article>
    </div>

    <form v-if="canManage" class="ws-limit-form" @submit.prevent="save">
      <label>
        <span>存储配额（GB）</span>
        <input v-model.trim="storageQuotaGb" class="input" inputmode="decimal" placeholder="留空使用平台默认值" />
      </label>
      <label>
        <span>月度成本上限（CNY）</span>
        <input v-model.trim="costBudgetCny" class="input" inputmode="decimal" placeholder="留空表示不限制" />
      </label>
      <button type="submit" class="btn btn-primary" :disabled="saving">
        <Loader2 v-if="saving" :size="13" class="animate-spin" /> 保存上限
      </button>
    </form>
    <p v-else-if="currentWorkspace?.type === 'personal'" class="ws-quiet-note">个人工作室使用平台默认配额；团队上限仅 owner/admin 可调整。</p>
  </section>
</template>

<script setup>
import { Coins, HardDrive, Loader2 } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { formatWorkspaceBytes as formatBytes } from '~/composables/useWorkspaceUsage'

const emit = defineEmits(['loaded'])
const { currentWorkspace, enabled, loaded } = useWorkspace()
const { usage, loading, error, storageQuotaGb, costBudgetCny, refresh, saveLimits } = useWorkspaceUsage()
const saving = ref(false)
const canManage = computed(() => currentWorkspace.value?.type === 'team'
  && (currentWorkspace.value.role === 'owner' || currentWorkspace.value.role === 'admin'))

async function load() {
  try { await refresh() } catch { /* 错误已在 composable 中展示 */ }
}
async function save() {
  saving.value = true
  try {
    await saveLimits()
    toast.success('工作室上限已更新')
  } catch (err) {
    toast.error(err?.message || '保存失败')
  } finally {
    saving.value = false
  }
}

watch(enabled, value => { if (value) load() }, { immediate: true })
watch(() => usage.value, value => emit('loaded', value), { immediate: true })
</script>
