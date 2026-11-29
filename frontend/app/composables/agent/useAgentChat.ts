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
 * U1 对话 SSE 客户端：fetch + ReadableStream 手解事件流（EventSource 不支持 POST）。
 * 事件协议与后端 agent-chat-stream.ts 对齐：delta / tool / plan / error / done。
 * 计划卡数据（plan + plan_hash + message_id）挂在对应 assistant 消息上，
 * execute 成功后由调用方刷新消息列（服务端已追加 system 进度消息）。
 */
import { api, BASE, authHeaders } from '~/composables/useApi'

export interface ChatAttachment { kind: string; name: string; path: string; size?: number }

export interface AgentMessage {
  id?: number
  role: 'user' | 'assistant' | 'system'
  content: string
  streaming?: boolean
  tools?: string[]
  plan?: any
  plan_hash?: string
  error?: string
  drama_id?: number
  created_at?: string
}

export function useAgentChat() {
  const messages = ref<AgentMessage[]>([])
  const sending = ref(false)
  const streamError = ref('')

  async function loadHistory(sessionId: number) {
    if (!sessionId) { messages.value = []; return }
    const detail: any = await api.get(`/agent-chat/sessions/${sessionId}`)
    messages.value = (detail?.messages || []).map((m: any) => ({
      id: m.id, role: m.role, content: m.content,
      plan: m.plan || undefined, plan_hash: m.plan?.plan_hash,
      drama_id: m.drama_id || undefined, created_at: m.created_at,
      executed: m.drama_id ? { batch_id: m.plan?._execution?.batch_id } : undefined,
    }))
  }

  /** 发送一轮对话：本地先挂 user + assistant 占位气泡，SSE 增量填充 */
  async function send(
    sessionId: number,
    payload: { message: string; skill_ids?: string[]; attachments?: ChatAttachment[]; config_id?: number },
  ) {
    if (sending.value) return
    sending.value = true
    streamError.value = ''
    const bubble: AgentMessage = { role: 'assistant', content: '', streaming: true, tools: [] }
    messages.value.push({ role: 'user', content: payload.message }, bubble)
    try {
      const resp = await fetch(`${BASE}/agent-chat/sessions/${sessionId}/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(payload),
      })
      if (!resp.ok || !resp.body) throw new Error(`流建立失败 (${resp.status})`)
      if (resp.status === 401) throw new Error('unauthorized')
      await consumeStream(resp.body, bubble)
    } catch (err: any) {
      streamError.value = err?.message || '对话失败'
      bubble.error = bubble.error || streamError.value
    } finally {
      bubble.streaming = false
      sending.value = false
    }
  }

  /** SSE 帧解析：\n\n 分帧，event:/data: 双行 */
  async function consumeStream(body: ReadableStream<Uint8Array>, bubble: AgentMessage) {
    const reader = body.getReader()
    const decoder = new TextDecoder()
    let buf = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true })
      let idx
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const frame = buf.slice(0, idx)
        buf = buf.slice(idx + 2)
        applyFrame(frame, bubble)
      }
    }
  }

  function applyFrame(frame: string, bubble: AgentMessage) {
    let event = 'message'
    let data = ''
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) data += line.slice(5).trim()
    }
    if (!data) return
    let parsed: any
    try { parsed = JSON.parse(data) } catch { return }
    if (event === 'delta') bubble.content += parsed.text || ''
    else if (event === 'tool') (bubble.tools ||= []).push(parsed.name)
    else if (event === 'plan') {
      bubble.plan = parsed
      bubble.plan_hash = parsed.plan_hash
      bubble.id = parsed.message_id
    } else if (event === 'error') {
      bubble.error = parsed.message || '生成失败'
      streamError.value = bubble.error
    } else if (event === 'done') {
      if (!bubble.id) bubble.id = parsed.message_id
    }
  }

  /** 确认执行闸门：携带服务端下发的 plan_hash，confirmed 恒为 true（按钮显式产物） */
  async function executePlan(sessionId: number, message: AgentMessage) {
    const res: any = await api.post(`/agent-chat/sessions/${sessionId}/execute`, {
      message_id: message.id, plan_hash: message.plan_hash, confirmed: true,
    })
    message.drama_id = res.drama_id
    return res as { batch_id: number; drama_id: number; over_threshold?: boolean; replayed?: boolean }
  }

  async function uploadAttachment(file: File): Promise<ChatAttachment> {
    const fd = new FormData()
    fd.append('file', file)
    const resp = await fetch(`${BASE}/agent-chat/upload`, { method: 'POST', body: fd, headers: authHeaders() })
    const json = await resp.json()
    if (!resp.ok || json.code >= 400) throw new Error(json.message || '上传失败')
    return json.data
  }

  async function fetchSkills() {
    return (await api.get('/agent-chat/skills')) as { id: string; name: string; description: string; category: string }[]
  }

  return { messages, sending, streamError, loadHistory, send, executePlan, uploadAttachment, fetchSkills }
}
