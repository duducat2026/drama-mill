/*
 * Drama Mill — episode 工作台逻辑模块（U6 成本双轨预估）
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */
/**
 * 视频成本预估拉取（U6）：参数变化防抖 400ms 调 POST /estimate/video，
 * 仅读价不提交任务；金额格式化与「入账为准」降级展示由调用方消费。
 * 独立 composable：BatchProductionPanel/各生产面板均已贴 300 行红线，逻辑不外溢。
 */
import { estimateAPI } from '~/composables/useApi'

export interface VideoEstimate {
  model: string
  provider: string
  billingType: string
  unitListPrice: number | null
  unitUserPrice: number | null
  listPrice: number | null
  userPrice: number | null
  missing: boolean
}

export function formatEstimatePrice(v: number | null | undefined): string {
  return typeof v === 'number' && Number.isFinite(v) ? `¥${v.toFixed(2)}` : '—'
}

export function useEpisodeCostEstimate(opts: {
  /** 返回当前解析后的模型名（空串 = 交后端按当前启用配置解析） */
  model: () => string
  /** 返回本次提交的 config_id（0/undefined = 交后端解析） */
  configId?: () => number | undefined
  count: () => number
  /** 单条时长（秒） */
  duration: () => number
}) {
  const estimate = ref<VideoEstimate | null>(null)
  const loading = ref(false)
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastErr = ''

  async function fetchNow() {
    const count = Math.max(1, Number(opts.count()) || 1)
    const duration = Math.max(0, Number(opts.duration()) || 5)
    loading.value = true
    try {
      estimate.value = await estimateAPI.video({
        model: opts.model() || undefined,
        configId: opts.configId?.() || undefined,
        count,
        duration,
      })
      lastErr = ''
    } catch (e: any) {
      // 预估失败不阻断生产：置空由 UI 降级为「以入账为准」
      lastErr = e?.message || ''
      estimate.value = null
    } finally {
      loading.value = false
    }
  }

  function refresh() {
    if (timer) clearTimeout(timer)
    timer = setTimeout(fetchNow, 400)
  }

  // immediate：首次挂载即防抖取数，否则参数不变时 estimate 永远为空
  watch(
    () => [opts.model(), opts.configId?.(), opts.count(), opts.duration()],
    refresh,
    { immediate: true },
  )

  onScopeDispose(() => { if (timer) clearTimeout(timer) })

  return { estimate, loading, refresh, lastErr: () => lastErr, formatPrice: formatEstimatePrice }
}
