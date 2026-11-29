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
/** U1 左列会话列表：新建 / 切换 / 删除（原生 confirm 从简，风格与全站一致） */
import { Plus, Trash2, MessagesSquare } from 'lucide-vue-next'

const props = defineProps<{
  sessions: any[]
  currentId: number
}>()
void props

const emit = defineEmits<{
  create: []
  select: [id: number]
  remove: [id: number]
}>()

function confirmRemove(s: any) {
  if (window.confirm(`删除会话「${s.title}」？消息将保留在后台可恢复。`)) emit('remove', s.id)
}
</script>

<template>
  <aside class="session-list card">
    <div class="session-head">
      <span class="session-title"><MessagesSquare :size="14" /> 创作会话</span>
      <button class="btn btn-sm" @click="emit('create')">
        <Plus :size="13" /> 新建
      </button>
    </div>
    <ul class="session-items">
      <li
        v-for="s in sessions"
        :key="s.id"
        class="session-item"
        :class="{ on: s.id === currentId }"
        @click="emit('select', s.id)"
      >
        <span class="session-name">{{ s.title }}</span>
        <button class="session-del" title="删除会话" @click.stop="confirmRemove(s)">
          <Trash2 :size="13" />
        </button>
      </li>
      <li v-if="!sessions.length" class="session-empty">还没有会话，开始第一段创作对话</li>
    </ul>
  </aside>
</template>

<style scoped>
.session-list { display: flex; flex-direction: column; gap: 8px; padding: 12px; width: 220px; flex: none; align-self: flex-start; }
.session-head { display: flex; align-items: center; justify-content: space-between; }
.session-title { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text-secondary, #999); }
.session-items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; max-height: 60vh; overflow-y: auto; }
.session-item {
  display: flex; align-items: center; justify-content: space-between; gap: 6px;
  padding: 8px 10px; border-radius: 8px; cursor: pointer; font-size: 13px;
}
.session-item:hover { background: var(--bg-secondary, rgba(128, 128, 128, 0.08)); }
.session-item.on { background: var(--accent-soft, rgba(79, 195, 247, 0.14)); color: var(--accent, #4fc3f7); }
.session-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.session-del { border: none; background: none; cursor: pointer; color: var(--text-secondary, #999); opacity: 0; padding: 2px; display: inline-flex; }
.session-item:hover .session-del { opacity: 1; }
.session-del:hover { color: var(--danger, #ef5350); }
.session-empty { font-size: 12px; color: var(--text-secondary, #999); padding: 8px 4px; }
</style>
