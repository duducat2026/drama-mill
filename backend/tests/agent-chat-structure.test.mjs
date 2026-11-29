import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

/**
 * U1 结构锁定：agent-chat 路由族（SSE 会话 + FD-07 确认闸门）。
 * 逐字关键不变量：streamSSE 必须是流实现、闸门三要素（hash 比对/显式 confirmed/
 * 阈值列）、归属校验非本人 404、nginx 禁缓冲 location。
 */

test('agent-chat route family is mounted under authenticated api surface', () => {
  const index = read('src/index.ts')
  assert.match(index, /import agentChat from '\.\/routes\/agent-chat\.js'/)
  assert.match(index, /api\.route\('\/agent-chat', agentChat\)/)
  // mount 在 api 子应用上 → 继承 api.use('*', authMiddleware)
  assert.match(index, /api\.use\('\*', authMiddleware\)/)
})

test('stream endpoint is real SSE via hono streamSSE with the five-event protocol', () => {
  const stream = read('src/routes/agent-chat-stream.ts')
  assert.match(stream, /import \{ streamSSE \} from 'hono\/streaming'/)
  assert.match(stream, /return streamSSE\(c, async \(stream\) =>/)
  for (const event of ['delta', 'tool', 'plan', 'error', 'done']) {
    assert.ok(stream.includes(`event: '${event}'`), `missing SSE event: ${event}`)
  }
  // director 走 Agent.stream 且整段流生成占住文本并发槽
  assert.match(stream, /mastra\.getAgent\('director'\)/)
  assert.match(stream, /withTextSlot\(async \(\) =>/)
  assert.match(stream, /agent\.stream\(messages, \{ maxSteps: 8, requestContext \}\)/)
  // Mastra 新流式协议字段（防止回退到 part.text-only 导致空流）
  assert.match(stream, /part\.text \|\| part\.payload\?\.text/)
})

test('execute endpoint enforces the FD-07 gate: hash match + explicit confirm + threshold column', () => {
  const exec = read('src/routes/agent-chat-execute.ts')
  // ② plan_hash 服务端重算比对；执行元数据不得改变原始计划哈希
  assert.match(exec, /planHash\(purePlan\)/)
  assert.match(exec, /_execution: _executionMeta, \.\.\.purePlan/)
  assert.match(exec, /String\(body\.plan_hash\) !== serverHash/)
  // ③ confirmed 必须显式 true，服务端不接受任何自动执行
  assert.match(exec, /body\.confirmed !== true/)
  // ④ 用户级阈值列参与判断
  assert.match(exec, /schema\.users\.agentConfirmThreshold/)
  // ⑤ 幂等：已执行消息直接回放
  assert.match(exec, /msg\.dramaId && plan\._execution\?\.batch_id/)
  // 写库动作只委托 executor，路由本体不出现 insert/update
  assert.doesNotMatch(exec, /db\.insert\(/)
})

test('session ownership failures answer 404, never 403 (no existence leak)', () => {
  const sessions = read('src/routes/agent-chat-sessions.ts')
  const stream = read('src/routes/agent-chat-stream.ts')
  const exec = read('src/routes/agent-chat-execute.ts')
  for (const src of [sessions, stream, exec]) {
    assert.match(src, /getSessionOwned\(user\.id, /)
    assert.match(src, /notFound\(c, '会话不存在'\)/)
    assert.doesNotMatch(src, /forbidden|403/i)
  }
  // 归属过滤下推 SQL：查询必须带 userId 条件
  const svc = read('src/services/director-session.ts')
  assert.match(svc, /eq\(schema\.agentSessions\.userId, userId\)/)
  assert.match(svc, /and\(eq\(schema\.agentSessions\.workspaceId, workspaceId\), eq\(schema\.agentSessions\.userId, userId\)\)/)
})

test('director session service owns all agent_sessions/messages persistence', () => {
  const svc = read('src/services/director-session.ts')
  assert.match(svc, /schema\.agentSessions/)
  assert.match(svc, /schema\.agentMessages/)
  // 软删只改 status，消息保留
  assert.match(svc, /set\(\{ status: 'deleted', updatedAt: now\(\) \}\)/)
  // 路由层禁止绕过服务直接写两张会话表
  for (const route of ['agent-chat.ts', 'agent-chat-sessions.ts', 'agent-chat-stream.ts', 'agent-chat-execute.ts']) {
    const src = read(`src/routes/${route}`)
    assert.doesNotMatch(src, /db\.insert\(schema\.agentMessages/, `${route} must persist via director-session`)
  }
})

test('nginx serves agent-chat SSE with buffering off and extended timeouts', () => {
  const conf = readFileSync(new URL('../../nginx/drama-mill.common.conf', import.meta.url), 'utf8')
  assert.match(conf, /location \/api\/v1\/agent-chat\/ \{/)
  const block = conf.slice(conf.indexOf('location /api/v1/agent-chat/'))
  assert.match(block, /proxy_buffering off/)
  assert.match(block, /proxy_read_timeout 600s/)
})

test('database migrations: sessions tables in drizzle + DDL, threshold column ensured', () => {
  const schemaContent = read('src/db/schema-content.ts')
  const mysql = read('src/db/mysql-schema-content.ts')
  const columns = read('src/db/migrations-columns.ts')
  const users = read('src/db/schema-config.ts')

  assert.match(schemaContent, /export const agentSessions = mysqlTable\('agent_sessions'/)
  assert.match(schemaContent, /export const agentMessages = mysqlTable\('agent_messages'/)
  assert.match(mysql, /CREATE TABLE IF NOT EXISTS agent_sessions/)
  assert.match(mysql, /CREATE TABLE IF NOT EXISTS agent_messages/)
  assert.match(users, /agentConfirmThreshold: double\('agent_confirm_threshold'\)\.notNull\(\)\.default\(10\)/)
  assert.match(columns, /agent_confirm_threshold/)
})
