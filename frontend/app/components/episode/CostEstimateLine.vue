<!--
  Drama Mill — 成本双轨预估行（U6）：刊例价划线 + 用户折后价 + 入账对账提示
  AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
-->
<template>
  <span v-if="text" class="cost-estimate-line" :title="tip">{{ text }}</span>
</template>

<script setup>
import { useEpisodeCostEstimate } from '~/composables/episode/useEpisodeCostEstimate'

// 值型 props（computed 在模板中已解包）；函数型 opts 由下方 getter 适配给 composable
const props = defineProps({
  model: { type: String, default: '' },
  configId: { type: Number, default: undefined },
  count: { type: Number, required: true },
  duration: { type: Number, required: true },
  label: { type: String, default: '' },
})

const { estimate, loading, formatPrice } = useEpisodeCostEstimate({
  model: () => props.model,
  configId: () => props.configId,
  count: () => props.count,
  duration: () => props.duration,
})

const text = computed(() => {
  if (loading.value) return `${props.label || '预估'} 计算中…`
  const e = estimate.value
  if (!e || e.missing) return `${props.label || '预估'} 无价目 · 以入账为准`
  const user = formatPrice(e.userPrice)
  const list = formatPrice(e.listPrice)
  const hasDiscount = e.listPrice !== null && e.userPrice !== null && e.userPrice < e.listPrice
  return `${props.label || '本批预估'} ${hasDiscount ? `${list} ` : ''}${user} / ${Math.max(1, props.count)} 条`
})

const tip = computed(() => {
  const e = estimate.value
  if (!e) return '预估不可得（模型无价目或未配置），实际以入账为准'
  const n = Math.max(1, props.count)
  return [
    `模型 ${e.model || '当前启用'} · ${n} 条 × ${props.duration}s`,
    e.listPrice !== null ? `刊例价 ${formatPrice(e.listPrice)}（单价 ${formatPrice(e.unitListPrice)}/秒）` : '',
    e.userPrice !== null ? `折后价 ${formatPrice(e.userPrice)}（单价 ${formatPrice(e.unitUserPrice)}/秒）` : '',
    '预估按目录价实时计算，实际消耗以入账为准',
  ].filter(Boolean).join(' · ')
})
</script>

<style scoped>
.cost-estimate-line {
  font-size: 11px;
  color: var(--text-dim, #888);
  white-space: nowrap;
}
</style>
