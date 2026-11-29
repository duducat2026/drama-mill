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
/** U1 输入区：附件（.txt/.md/.docx 即小说文稿）、`/` 技能弹层（FD-05）、发送 */
import { Paperclip, Send, Sparkles, X, Loader2 } from 'lucide-vue-next'
import { useAgentChat } from '~/composables/agent/useAgentChat'

const props = defineProps<{ sending: boolean }>()
const emit = defineEmits<{ send: [payload: { message: string; skill_ids: string[]; attachments: any[] }] }>()

const chat = useAgentChat()
const text = ref('')
const attachments = ref<any[]>([])
const pickedSkills = ref<string[]>([])
const uploading = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

const skills = ref<{ id: string; name: string; description: string; category: string }[]>([])
const showSkills = ref(false)
const skillFilter = ref('')

async function ensureSkills() {
  if (skills.value.length) return
  try { skills.value = await chat.fetchSkills() } catch { skills.value = [] }
}

function onInput() {
  // 行首 `/` 触发技能弹层；后续输入作为过滤词
  if (text.value.startsWith('/')) {
    showSkills.value = true
    skillFilter.value = text.value.slice(1)
    ensureSkills()
  } else if (showSkills.value && !text.value.startsWith('/')) {
    showSkills.value = false
  }
}

function filteredSkills() {
  const kw = skillFilter.value.trim().toLowerCase()
  if (!kw) return skills.value
  return skills.value.filter(s => `${s.name}${s.description}`.toLowerCase().includes(kw))
}

function pickSkill(id: string) {
  if (!pickedSkills.value.includes(id)) pickedSkills.value = [...pickedSkills.value, id]
  showSkills.value = false
  text.value = ''
}

function dropSkill(id: string) {
  pickedSkills.value = pickedSkills.value.filter(s => s !== id)
}

async function onFile(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return
  uploading.value = true
  try {
    attachments.value = [...attachments.value, await chat.uploadAttachment(file)]
  } catch (err: any) {
    window.alert(err?.message || '附件上传失败')
  } finally {
    uploading.value = false
    if (fileInput.value) fileInput.value.value = ''
  }
}

function submit() {
  const message = text.value.trim()
  if (!message || props.sending) return
  emit('send', { message, skill_ids: pickedSkills.value, attachments: attachments.value })
  text.value = ''
  attachments.value = []
  pickedSkills.value = []
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    submit()
  }
}
</script>

<template>
  <div class="composer">
    <div v-if="showSkills" class="skill-pop card">
      <div v-for="s in filteredSkills()" :key="s.id" class="skill-item" @click="pickSkill(s.id)">
        <Sparkles :size="13" />
        <div>
          <b>{{ s.name }}</b>
          <p>{{ s.description }}</p>
        </div>
        <span class="tag">{{ s.category }}</span>
      </div>
      <p v-if="!filteredSkills().length" class="skill-empty">没有匹配的技能</p>
    </div>

    <div v-if="pickedSkills.length || attachments.length" class="picks">
      <span v-for="sid in pickedSkills" :key="sid" class="pick chip">
        <Sparkles :size="12" /> {{ sid.split('/').pop() }}
        <button class="pick-x" @click="dropSkill(sid)"><X :size="11" /></button>
      </span>
      <span v-for="a in attachments" :key="a.path" class="pick chip">
        <Paperclip :size="12" /> {{ a.name }}
        <button class="pick-x" @click="attachments = attachments.filter(x => x.path !== a.path)"><X :size="11" /></button>
      </span>
    </div>

    <div class="composer-row">
      <button class="icon-btn" title="上传文稿（.txt/.md/.docx）" :disabled="uploading" @click="fileInput?.click()">
        <Loader2 v-if="uploading" :size="16" class="spin" />
        <Paperclip v-else :size="16" />
      </button>
      <input ref="fileInput" type="file" accept=".txt,.md,.docx" hidden @change="onFile" />
      <textarea
        v-model="text"
        class="input composer-input"
        rows="2"
        placeholder="描述创作意图，例如：把《宋词三百首》做成 20 集竖屏短剧 ·  输入 / 选用技能"
        @input="onInput"
        @keydown="onKeydown"
      ></textarea>
      <button class="btn btn-primary" :disabled="!text.trim() || sending" @click="submit">
        <Send :size="14" /> {{ sending ? '生成中…' : '发送' }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.composer { position: relative; display: flex; flex-direction: column; gap: 8px; }
.composer-row { display: flex; align-items: flex-end; gap: 8px; }
.composer-input { flex: 1; resize: vertical; min-height: 44px; }
.icon-btn { border: none; background: none; cursor: pointer; color: var(--text-secondary, #999); padding: 8px; display: inline-flex; }
.icon-btn:hover { color: var(--accent, #4fc3f7); }
.skill-pop {
  position: absolute; bottom: calc(100% + 6px); left: 0; right: 0; z-index: 20;
  max-height: 300px; overflow-y: auto; padding: 6px; display: flex; flex-direction: column; gap: 2px;
}
.skill-item { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 8px; cursor: pointer; }
.skill-item:hover { background: var(--bg-secondary, rgba(128, 128, 128, 0.08)); }
.skill-item p { margin: 2px 0 0; font-size: 12px; color: var(--text-secondary, #999); }
.skill-empty { padding: 10px; font-size: 13px; color: var(--text-secondary, #999); }
.picks { display: flex; flex-wrap: wrap; gap: 6px; }
.chip {
  display: inline-flex; align-items: center; gap: 5px; padding: 3px 9px; border-radius: 999px; font-size: 12px;
  background: var(--accent-soft, rgba(79, 195, 247, 0.14)); color: var(--accent, #4fc3f7);
}
.pick-x { border: none; background: none; cursor: pointer; color: inherit; display: inline-flex; padding: 0; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
</style>
