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

<script setup lang="ts">
/**
 * 首页创作引导条（FD-03）：一句创作意图直达 /agent 会话页。
 * 文案表 U1 §6：引导句「说出你的故事，剩下交给创作 Agent」（B-006 改写版）。
 */
import { Wand2, ArrowRight } from 'lucide-vue-next'

const draft = ref('')

function go() {
  const text = draft.value.trim()
  navigateTo(text ? `/agent?draft=${encodeURIComponent(text)}` : '/agent')
}
</script>

<template>
  <section class="agent-hero card">
    <span class="hero-icon"><Wand2 :size="16" /></span>
    <input
      v-model="draft"
      class="input hero-input"
      placeholder="说出你的故事：把小说做成短剧、把文稿做成资讯播报……"
      @keydown.enter="go"
    />
    <button class="btn hero-btn" @click="go">
      <ArrowRight :size="14" /> 开始创作
    </button>
  </section>
</template>

<style scoped>
.agent-hero { display: flex; align-items: center; gap: 10px; padding: 12px 14px; margin-bottom: 4px; }
.hero-icon {
  width: 32px; height: 32px; border-radius: 50%; flex: none; display: inline-flex;
  align-items: center; justify-content: center;
  background: var(--accent-soft, rgba(79, 195, 247, 0.15)); color: var(--accent, #4fc3f7);
}
.hero-input { flex: 1; border: none; background: transparent; }
.hero-input:focus { outline: none; box-shadow: none; }
.hero-btn { flex: none; }
</style>
