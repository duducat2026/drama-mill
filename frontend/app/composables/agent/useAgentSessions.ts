/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * U1 创作会话列表状态：CRUD API 客户端 + 当前会话选中。
 * 消息流不在这里——SSE 生命周期归 useAgentChat，避免双份状态源。
 */
import { api, BASE, authHeaders } from '~/composables/useApi'

export interface AgentSession {
  id: number
  title: string
  status: string
  created_at?: string
  updated_at?: string
}

export function useAgentSessions() {
  const sessions = useState<AgentSession[]>('agent-sessions', () => [])
  const currentId = useState<number>('agent-current-session', () => 0)
  const loading = useState<boolean>('agent-sessions-loading', () => false)

  async function fetchSessions() {
    loading.value = true
    try {
      sessions.value = (await api.get('/agent-chat/sessions')) as AgentSession[]
    } finally {
      loading.value = false
    }
  }

  async function createSession(firstMessage = ''): Promise<number> {
    const data: any = await api.post('/agent-chat/sessions', { message: firstMessage })
    currentId.value = data.id
    await fetchSessions()
    return data.id
  }

  async function renameSession(id: number, title: string) {
    // api 门面无 patch 封装，改名直连 PATCH 端点
    await fetch(`${BASE}/agent-chat/sessions/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ title }),
    })
    await fetchSessions()
  }

  async function deleteSession(id: number) {
    await api.del(`/agent-chat/sessions/${id}`)
    if (currentId.value === id) currentId.value = 0
    await fetchSessions()
  }

  function selectSession(id: number) {
    currentId.value = id
  }

  return { sessions, currentId, loading, fetchSessions, createSession, renameSession, deleteSession, selectSession }
}
