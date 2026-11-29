<!--
  Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
  Copyright (C) 2026 Drama Mill <52859273@qq.com>

  This program is free software: you can redistribute it and/or modify
  it under the terms of the GNU Affero General Public License as published by
  the Free Software Foundation, either version 3 of the License, or
  (at your option) any later version.

  This program is distributed in the hope that it will be useful,
  but WITHOUT ANY WARRANTY; without even the implied warranty of
  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
  GNU Affero General Public License for more details.

  You should have received a copy of the GNU Affero General Public License
  along with this program.  If not, see <https://www.gnu.org/licenses/>.
-->

<template>
  <div class="settings-page">
    <h1 v-if="!cfgPage" class="page-title">设置中心</h1>
    <div v-if="!cfgPage" class="settings-layout">
      <aside class="settings-nav">
        <div class="nav-group">
          <div class="nav-group-label">基础</div>
          <button v-for="t in baseTabs" :key="t.id" :class="['nav-item', { active: tab === t.id }]" @click="tab = t.id">
            <component :is="t.icon" :size="14" />
            {{ t.label }}
          </button>
        </div>
      </aside>

      <div class="settings-content">
        <!-- ===== AI 服务配置 ===== -->
        <LazySettingsAiPanel v-if="tab === 'ai'" />
        <!-- ===== 工作室与团队 ===== -->
        <LazySettingsWorkspacePanel v-else-if="tab === 'workspace'" />
        <!-- ===== 后台看门狗 ===== -->
        <LazySettingsWatchdogPanel v-else-if="tab === 'watchdogs'" class="settings-scroll" />
        <!-- ===== 风格预设 ===== -->
        <LazySettingsStylesPanel v-else-if="tab === 'styles'" />
        <!-- ===== 模型价格 ===== -->
        <LazySettingsPricesPanel v-else-if="tab === 'prices'" />
        <!-- ===== 开放 API 凭证 ===== -->
        <LazyOpenApiKeyManager v-else-if="tab === 'open-api'" />
      </div>
    </div>

    <!-- AI 配置独立编辑器 / 极简生成测试弹层（共享同一份页面状态） -->
    <LazySettingsCfgEditor v-if="cfgPage" />
    <LazySettingsGenTestDialog />

    <ConfirmDialog
      :open="!!styleToDelete"
      title="删除风格预设"
      :message="`确定删除风格「${styleToDelete?.name}」？已使用此风格的项目不受影响，但删除的内置风格重启后可能恢复，建议改用「停用」。`"
      :loading="deletingStyle"
      @confirm="confirmDelStyle"
      @cancel="styleToDelete = null"
    />
    <ConfirmDialog
      :open="aiCallConfirmingOff"
      title="关闭模型调用总开关"
      icon="warn"
      :message="aiCallOffMessage(aiCallActiveTasks)"
      confirm-text="仍要关闭"
      loading-text="关闭中..."
      :loading="aiCallSubmitting"
      @confirm="onAiCallOffConfirmed"
      @cancel="cancelAiCallOff"
    />
  </div>
</template>

<script setup>
import { Plus, Pencil, Trash2, Loader2, Cpu, Palette, Star, Power, AlertTriangle, TimerReset, ArrowLeft, FileText, Image, Video, Coins, KeyRound, Building2 } from 'lucide-vue-next'
// 六个 settings 面板/编辑器/弹层走 <Lazy*> 自动导入分包：切面板才按需拉 chunk，
// SSR 首屏与 hydration 由 Nuxt lazy-components 机制兜底，勿改回显式 import。
import { useSettingsPage } from '~/composables/settings/useSettingsPage'

// 列表与独立表单复用配置逻辑，路径变化时重建页面，查询参数切换 Tab 不重建。
definePageMeta({ key: route => route.path })
// id 顺序与 useSettingsPage 的 SETTINGS_TAB_IDS 保持一致（tab 已进 URL，测试做等值校验）
const { t } = useI18n()
const baseTabs = [
  { id: 'ai', label: 'AI 服务', icon: Cpu },
  { id: 'workspace', label: '工作室', icon: Building2 },
  { id: 'prices', label: '模型价格', icon: Coins },
  { id: 'watchdogs', label: '后台看门狗', icon: TimerReset },
  { id: 'styles', label: '风格预设', icon: Palette },
  { id: 'open-api', label: t('openApi.keys.tab'), icon: KeyRound },
]
// 页面级共享状态由门面 composable 持有并 provide 给各面板子组件。
const {
  tab, cfgPage,
  loadCfgs, loadStylePresets, loadCfgEditor, refreshAiCall, refreshWatchdogs,
  styleToDelete, deletingStyle, confirmDelStyle,
  aiCallConfirmingOff, aiCallSubmitting, aiCallActiveTasks, aiCallOffMessage,
  onAiCallOffConfirmed, cancelAiCallOff,
} = useSettingsPage()

// 只拉激活面板的数据：进页面/切面板各触发一次，prices 面板自带 onMounted 自加载。
// refreshAiCall 例外：全站模型调用开关状态（顶栏与看门狗面板提示共用），进页面即对齐一次。
const PANEL_LOADERS = { ai: loadCfgs, styles: loadStylePresets, watchdogs: refreshWatchdogs }
onMounted(() => {
  if (cfgPage.value) loadCfgEditor()
  else { refreshAiCall(); PANEL_LOADERS[tab.value]?.() }
})
watch(tab, (id) => { if (!cfgPage.value) PANEL_LOADERS[id]?.() })
</script>

<style scoped src="assets/styles/settings.css"></style>
