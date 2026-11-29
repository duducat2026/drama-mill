/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** 工作室存储/月度成本用量与团队配额编辑。 */
import { workspaceUsageAPI, type WorkspaceUsage } from '~/api/workspace'

const GIB = 1024 ** 3

export function formatWorkspaceBytes(bytes: number | null | undefined) {
  if (bytes == null) return '-'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let index = 0
  while (value >= 1024 && index < units.length - 1) { value /= 1024; index++ }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`
}

export function useWorkspaceUsage() {
  const usage = ref<WorkspaceUsage | null>(null)
  const loading = ref(false)
  const error = ref('')
  const storageQuotaGb = ref('')
  const costBudgetCny = ref('')

  async function refresh() {
    loading.value = true
    error.value = ''
    try {
      usage.value = await workspaceUsageAPI.get()
      storageQuotaGb.value = usage.value.storage.custom_quota ? String(Number((usage.value.storage.quota_bytes / GIB).toFixed(2))) : ''
      costBudgetCny.value = usage.value.monthly_cost.budget_cny == null ? '' : String(usage.value.monthly_cost.budget_cny)
    } catch (err: any) {
      error.value = err?.message || '工作室用量加载失败'
      throw err
    } finally {
      loading.value = false
    }
  }

  async function saveLimits() {
    const quotaGb = storageQuotaGb.value.trim()
    const budget = costBudgetCny.value.trim()
    if (quotaGb && (!Number.isFinite(Number(quotaGb)) || Number(quotaGb) < 0)) throw new Error('存储配额必须是非负数字')
    if (budget && (!Number.isFinite(Number(budget)) || Number(budget) < 0)) throw new Error('成本上限必须是非负数字')
    const { updateWorkspace } = useWorkspace()
    await updateWorkspace({
      storage_quota_bytes: quotaGb ? Math.round(Number(quotaGb) * GIB) : null,
      monthly_cost_budget_cny: budget ? Number(budget) : null,
    })
    await refresh()
  }

  return { usage, loading, error, storageQuotaGb, costBudgetCny, refresh, saveLimits }
}
