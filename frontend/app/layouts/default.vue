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

<!--
  用户侧全局布局：毛玻璃顶栏（品牌/主导航/账号区）+ 条件横幅 + 内容槽
  跨页面复用，页面级数据不进布局；AI 配置缺失与总开关关闭各占一条横幅
-->
<template>
  <div class="shell">
    <header class="header">
      <div class="header-left">
        <button class="brand" @click="navigateTo('/')">
          <div class="brand-mark">
            <img v-if="showBrandImage" :src="brandLogo" :alt="t('shell.brand')" class="brand-logo" @error="showBrandImage = false" />
            <span v-else class="brand-fallback">剧</span>
          </div>
          <div class="brand-text">
            <span class="brand-name">{{ t('shell.brand') }}</span>
            <span class="brand-sub">Drama Mill</span>
          </div>
        </button>
      </div>

      <WorkspaceSwitcher />

      <CommonAppHeaderNav />

      <!-- 账号区固定在顶栏最右：改密/登出在任意用户页一步可达 -->
      <div class="header-right">
        <CommonLocaleSwitcher />
        <UserMenu />
      </div>
    </header>

    <!-- 缺任一服务类型的活跃配置就挂引导横幅；总开关关闭时让位给开关横幅，避免同色双横幅叠排 -->
    <div v-if="missingConfigLabels.length && aiCallEnabled" class="config-banner">
      <TriangleAlert :size="14" :stroke-width="1.8" />
      <span>{{ t('shell.missingConfig', { types: missingConfigLabels.join(locale === 'en' ? ', ' : '、') }) }}</span>
      <NuxtLink to="/settings" class="config-banner-link">{{ t('shell.goSettings') }}</NuxtLink>
    </div>

    <!-- 模型调用总开关关闭：全站显式提示，防止用户在不知情状态下反复触发生成 -->
    <div v-if="!aiCallEnabled" class="config-banner is-ai-off">
      <PowerOff :size="14" :stroke-width="1.8" />
      <span>{{ t('shell.aiOff') }}</span>
      <button type="button" class="config-banner-link" :disabled="aiCallSubmitting" @click="onAiCallToggle(true)">{{ t('shell.enableAi') }}</button>
    </div>

    <main class="content">
      <slot />
    </main>
  </div>
</template>

<script setup>
import { PowerOff, TriangleAlert } from 'lucide-vue-next'
import { aiConfigAPI } from '~/composables/useApi'
import { useAiSwitch } from '~/composables/useAiSwitch'
import brandLogo from '~/assets/drama-mill-logo-128.png'

const route = useRoute()
const { t, locale } = useI18n()
const showBrandImage = ref(true)

// 模型调用总开关：与设置页/工作台共享单例状态
const { aiCallEnabled, aiCallSubmitting, refreshAiCall, toggleAiCall } = useAiSwitch()
async function onAiCallToggle(next) {
  try { await toggleAiCall(next) } catch { /* toast 由具体页面处理，布局只负责展示 */ }
}

// 三类服务都要有启用配置；缺哪类报哪类中文名
const SERVICE_TYPE_LABELS = { text: 'shell.text', image: 'shell.image', video: 'shell.video' }
const missingConfigLabels = ref([])

async function checkAiConfigs() {
  try {
    const configs = await aiConfigAPI.list()
    missingConfigLabels.value = Object.entries(SERVICE_TYPE_LABELS)
      .filter(([type]) => !configs.some(c => c.service_type === type && c.is_active))
      .map(([, label]) => t(label))
  } catch { /* 配置检查失败不阻塞页面 */ }
}

onMounted(() => { checkAiConfigs(); refreshAiCall() })
// 布局跨页面复用、onMounted 只跑一次：路由切换时补一次检查，覆盖设置页保存后返回的场景
watch(() => route.path, () => { checkAiConfigs(); refreshAiCall() })
</script>

<style scoped>
.shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: hidden;
  background: var(--bg-base);
}

/* —— 顶栏：半透明毛玻璃条 —— */
.header {
  position: relative;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 32px;
  height: 60px;
  flex-shrink: 0;
  padding: 0 24px;
  background: rgba(251,251,253,0.72);
  backdrop-filter: blur(20px) saturate(180%);
  -webkit-backdrop-filter: blur(20px) saturate(180%);
  border-bottom: 1px solid var(--border);
}
.header-left { display: flex; align-items: center; }

.brand {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 4px 8px 4px 4px;
  border: none;
  border-radius: var(--radius);
  background: transparent;
  cursor: pointer;
  text-decoration: none;
  transition: background 0.18s var(--ease-out);
}
.brand:hover { background: var(--bg-hover); }
.brand:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3.5px var(--button-focus);
}
.brand-mark {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  overflow: hidden;
  background: var(--text-0);
  border-radius: 9px;
}
.brand-logo {
  display: block;
  width: 22px;
  height: 22px;
  object-fit: contain;
}
.brand-fallback {
  font-size: 15px;
  font-weight: 700;
  line-height: 1;
  color: #fff;
}
.brand-text {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  line-height: 1.15;
}
.brand-name {
  font-size: 15px;
  font-weight: 700;
  letter-spacing: -0.01em;
  color: var(--text-0);
}
.brand-sub {
  margin-top: 1px;
  font-size: 10px;
  font-weight: 400;
  letter-spacing: 0.04em;
  color: var(--text-3);
}

/* —— 账号区：永远贴最右 —— */
.header-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 10px;
}

/* —— 警示横幅（缺配置 / 开关关闭共用版式）—— */
.config-banner {
  position: relative;
  z-index: 9;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  padding: 8px 24px;
  font-size: 12.5px;
  color: #92400e;
  background: #fffbeb;
  border-bottom: 1px solid #fde68a;
}
.config-banner-link {
  margin-left: auto;
  padding: 2px 10px;
  border: 1px solid #fcd34d;
  border-radius: var(--radius-pill);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.6;
  color: #b45309;
  text-decoration: none;
  transition: all 0.18s var(--ease-out);
}
.config-banner-link:hover { background: #fef3c7; color: #92400e; }
/* 开关横幅的「立即打开」是 button：补齐光标与字体继承，提交中降透明度 */
.is-ai-off .config-banner-link { cursor: pointer; font: inherit; line-height: 1.6; }
.is-ai-off .config-banner-link:disabled { opacity: 0.6; cursor: default; }

/* —— 内容槽 —— */
.content {
  display: flex;
  flex: 1;
  flex-direction: column;
  overflow: hidden;
}

/* —— 窄屏顶栏收敛：全局 css 的同名规则会被组件 scoped 样式覆盖，响应式规则必须写在组件内 —— */
@media (max-width: 1180px) {
  .header { gap: 14px; padding: 0 16px; }
}
@media (max-width: 900px) {
  .header { gap: 10px; }
  .brand-text { display: none; }
}
@media (max-width: 600px) {
  /* 双行顶栏：首行品牌/工作室/账号，次行整行主导航，保证 390px 下所有入口可达且不裁切 */
  .header { flex-wrap: wrap; height: auto; min-height: 60px; gap: 8px; padding: 8px 10px; }
  .header-right { gap: 6px; }
  .header-nav { order: 5; flex: 1 0 100%; justify-content: space-between; }
}
</style>
