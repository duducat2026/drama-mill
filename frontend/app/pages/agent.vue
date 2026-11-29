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
/** U1 对话式创作页（薄壳）：左会话列表 + 右消息流/输入区；?draft= 自动首发 */
import { useAgentSessions } from '~/composables/agent/useAgentSessions'
import { useAgentChat } from '~/composables/agent/useAgentChat'
import AgentSessionList from '~/components/agent/AgentSessionList.vue'
import AgentMessages from '~/components/agent/AgentMessages.vue'
import AgentComposer from '~/components/agent/AgentComposer.vue'

useHead({ title: '创作 Agent - Drama Mill' })

const route = useRoute()
const sessions = useAgentSessions()
const chat = useAgentChat()

onMounted(async () => {
  await sessions.fetchSessions()
  const first = sessions.sessions.value?.[0]
  const draft = String(route.query.draft || '')
  if (draft) {
    // 首页引导条跳转而来：新会话 + 自动发送（附件随行则一并透传）
    const id = await sessions.createSession(draft.slice(0, 60))
    await chat.send(id, { message: draft, skill_ids: [], attachments: [] })
    return
  }
  if (first) await onSelect(first.id)
})

async function onSelect(id: number) {
  sessions.selectSession(id)
  await chat.loadHistory(id)
}

async function onCreate() {
  await sessions.createSession('')
  chat.messages.value = []
}

async function onSend(payload: { message: string; skill_ids: string[]; attachments: any[] }) {
  let id = sessions.currentId.value
  if (!id) id = await sessions.createSession(payload.message.slice(0, 60))
  await chat.send(id, payload)
  await sessions.fetchSessions()
}
</script>

<template>
  <div class="agent-page">
    <AgentSessionList
      :sessions="sessions.sessions.value || []"
      :current-id="sessions.currentId.value"
      @create="onCreate"
      @select="onSelect"
      @remove="sessions.deleteSession"
    />
    <main class="agent-main card">
      <p v-if="chat.streamError.value" class="agent-error">{{ chat.streamError.value }}</p>
      <div class="agent-scroll">
        <AgentMessages
          :messages="chat.messages.value"
          :sending="chat.sending.value"
          :session-id="sessions.currentId.value"
          @executed="sessions.fetchSessions()"
        />
      </div>
      <AgentComposer :sending="chat.sending.value" @send="onSend" />
    </main>
  </div>
</template>

<style scoped>
.agent-page { display: flex; gap: 16px; align-items: flex-start; }
.agent-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 12px; padding: 16px; height: calc(100vh - 150px); }
.agent-scroll { flex: 1; overflow-y: auto; padding-right: 6px; }
.agent-error { margin: 0; color: var(--danger, #ef5350); font-size: 13px; }
@media (max-width: 760px) {
  .agent-page { flex-direction: column; }
  .agent-main { height: auto; min-height: 70vh; }
}
</style>
