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
 * U1 SSE 对话端点（全仓首个 streamSSE 消费方）。
 * 事件协议：delta（文本增量）/ tool（工具轨迹，只发名字）/ plan（结构化计划）/
 * error / done（携带 message_id + plan_hash 供 execute 闸门比对）。
 * 落库纪律：user 消息进流前落；assistant 消息在流结束后落（半流断连也落已生成
 * 部分并标注 interrupted，不让用户白等）。
 */
import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { mastra } from '../mastra/index.js'
import { buildAgentRequestContext } from '../agents/context.js'
import { withTextSlot } from '../utils/rate-config.js'
import { normalizeToolName } from '../services/agent-run.js'
import { badRequest, notFound } from '../utils/response.js'
import { logTaskError, logTaskStart } from '../utils/task-logger.js'
import { getSessionOwned, appendMessage, loadRecentMessages } from '../services/director-session.js'
import { planHash } from '../services/director-executor.js'
import { extractPlan, readSkillBody } from './agent-chat-shared.js'

const app = new Hono()

/** 拼当轮 user 消息全文：正文 + 技能块（slash 选装）+ 附件清单（路径原样透传） */
function composeUserMessage(body: any): string {
  const parts = [String(body.message || '').trim()]
  const skills = Array.isArray(body.skill_ids) ? body.skill_ids.slice(0, 3) : []
  for (const sid of skills) {
    const sname = String(sid).replace(/\.\./g, '').slice(0, 80)
    const raw = readSkillBody(sname)
    if (raw) parts.push(`【技能:${sname}】\n${raw}`)
  }
  const files = Array.isArray(body.attachments) ? body.attachments.slice(0, 5) : []
  if (files.length) {
    parts.push(['[附件]', ...files.map((f: any) => `- ${(f.kind || 'file')}: ${String(f.path || '').slice(0, 300)}`)].join('\n'))
  }
  return parts.filter(Boolean).join('\n\n')
}

// POST /agent-chat/sessions/:id/stream — director 流式对话
app.post('/sessions/:id/stream', async (c) => {
  const user = c.get('user')
  const sessionId = Number(c.req.param('id'))
  const owned = await getSessionOwned(user.id, sessionId, c.get('workspace').id)
  if (!owned) return notFound(c, '会话不存在')
  const body = await c.req.json().catch(() => null)
  if (!body || !String(body.message || '').trim()) return badRequest(c, 'message is required')

  const agent: any = mastra.getAgent('director')
  if (!agent) return badRequest(c, 'director agent unavailable')

  const content = composeUserMessage(body)
  const files = Array.isArray(body.attachments) ? body.attachments.slice(0, 5) : []
  const skills = Array.isArray(body.skill_ids) ? body.skill_ids.slice(0, 3) : []
  await appendMessage(owned, 'user', content, {
    attachmentsJson: files.length ? JSON.stringify(files) : undefined,
    skillIds: skills.length ? skills.join(',') : undefined,
  })
  logTaskStart('AgentChat', 'director', { sessionId, userId: user.id, chars: content.length })

  return streamSSE(c, async (stream) => {
    let fullText = ''
    let errored = ''
    try {
      const messages = await loadRecentMessages(user.id, owned.id, 20, c.get('workspace').id) || []
      const requestContext = buildAgentRequestContext({
        userId: user.id,
        workspaceId: c.get('workspace').id,
        sessionId: owned.id,
        // 防御式取参对齐 routes/agent.ts：前端可指定文本配置/模型，缺省走系统 active
        modelOverride: typeof body.model === 'string' && body.model.trim() ? body.model : undefined,
        textConfigId: typeof body.config_id === 'number' ? body.config_id : undefined,
      })
      // 整段流生成占住文本并发槽，避免槽位在建流瞬间释放导致限流失真
      await withTextSlot(async () => {
        const streamed: any = await agent.stream(messages, { maxSteps: 8, requestContext })
        for await (const part of streamed.fullStream) {
          if (part.type === 'text-delta') {
            // Mastra 新流式协议：增量文本在 payload.text（part.text 是旧 AI SDK 形状）
            const chunk = part.text || part.payload?.text || ''
            fullText += chunk
            await stream.writeSSE({ event: 'delta', data: JSON.stringify({ text: chunk }) })
          } else if (part.type === 'tool-call') {
            await stream.writeSSE({ event: 'tool', data: JSON.stringify({ name: normalizeToolName(part) }) })
          } else if (part.type === 'error') {
            // Mastra 把模型调用异常作为流内 part 下发（不 throw），必须接住
            errored = part.error?.message || part.payload?.error?.message || '生成失败'
          }
        }
      })
    } catch (err: any) {
      errored = err?.message || '生成失败'
      logTaskError('AgentChat', 'director', err)
    }

    // 流结束（含断连/出错）统一落库：已生成的部分不丢，出错轮标注 interrupted
    let messageId = 0
    let plan: any = null
    if (fullText || errored) {
      plan = extractPlan(fullText)
      const assistantText = fullText + (errored && !fullText ? `（生成中断：${errored}）` : '')
      messageId = await appendMessage(owned, 'assistant', assistantText, {
        planJson: plan ? JSON.stringify({ ...plan, plan_hash: planHash(plan) }) : undefined,
      })
    }

    if (errored) await stream.writeSSE({ event: 'error', data: JSON.stringify({ message: errored }) })
    if (plan) {
      await stream.writeSSE({ event: 'plan', data: JSON.stringify({ ...plan, plan_hash: planHash(plan), message_id: messageId }) })
    }
    await stream.writeSSE({ event: 'done', data: JSON.stringify({ session_id: owned.id, message_id: messageId }) })
  })
})

export default app
