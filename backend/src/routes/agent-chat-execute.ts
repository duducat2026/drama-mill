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
 * U1 确认执行端点（FD-07 闸门）— 计划变资产的唯一通道。
 * 五步硬校验：①消息归属+含计划 ②plan_hash 与服务端重算一致（防改版偷跑）
 * ③confirmed 必须显式为 true（服务端不信任任何自动执行）④成本超阈值的
 * 二次确认口径由前端承担、服务端记审计 ⑤幂等：已执行计划回既有结果不重跑。
 * 进度查询复用 GET /production-batch/:id，此处不新造轮子。
 */
import { Hono } from 'hono'
import { and, eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { success, badRequest, notFound } from '../utils/response.js'
import { logTaskStart } from '../utils/task-logger.js'
import { aiCallGuard } from '../services/ai-switch.js'
import { getPlanMessage, markMessageExecuted, appendMessage, getSessionOwned } from '../services/director-session.js'
import { executePlan, planHash } from '../services/director-executor.js'
import { getBatchForActor, getNovelForActor, getProjectForActor, ProjectAccessError } from '../services/project-access.js'
import { projectActor } from '../utils/workspace-scope.js'

const app = new Hono()

// POST /agent-chat/sessions/:id/execute — {message_id, plan_hash, confirmed}
app.post('/sessions/:id/execute', async (c) => {
  const blocked = aiCallGuard(c)
  if (blocked) return blocked

  const user = c.get('user')
  const sessionId = Number(c.req.param('id'))
  const owned = await getSessionOwned(user.id, sessionId, c.get('workspace').id)
  if (!owned) return notFound(c, '会话不存在')

  const body = await c.req.json().catch(() => null)
  const messageId = Number(body?.message_id)
  if (!messageId) return badRequest(c, 'message_id is required')

  const msg = await getPlanMessage(user.id, owned.id, messageId, c.get('workspace').id)
  if (!msg) return notFound(c, '计划消息不存在')

  const plan = JSON.parse(msg.planJson as string)
  // 执行元数据不参与创作计划哈希，保证首次执行后的重放仍通过同一版本校验
  const { plan_hash: _omit, _execution: _executionMeta, ...purePlan } = plan

  // ② hash 比对：前端所持版本必须与服务端落库版本一致，否则视为计划已过期
  const serverHash = planHash(purePlan)
  if (!body?.plan_hash || String(body.plan_hash) !== serverHash) {
    return badRequest(c, '计划已过期，请基于最新版本确认')
  }

  // ③ 显式确认：无论成本是否超阈值，一律要 confirmed:true（阈值只决定前端是否弹金额警示）
  if (body.confirmed !== true) return badRequest(c, '执行计划需要显式确认')

  // ⑤ 幂等：回放前重新校验项目、批次与小说归属，权限撤销后不得泄露执行结果
  if (msg.dramaId && plan._execution?.batch_id) {
    const actor = projectActor(c)
    const dramaId = Number(msg.dramaId)
    const batchId = Number(plan._execution.batch_id)
    const novelId = Number(plan._execution.novel_id)
    if (!dramaId || !batchId || !novelId) return notFound(c, '计划执行结果不存在')
    try {
      await getProjectForActor(actor, dramaId, 'view')
      const batch = await getBatchForActor(actor, batchId, 'view')
      if (!batch) return notFound(c, '计划执行结果不存在')
      await getNovelForActor(actor, novelId, 'view')
      const [item] = await db.select({ id: schema.productionBatchItems.id }).from(schema.productionBatchItems)
        .where(and(
          eq(schema.productionBatchItems.batchId, batchId),
          eq(schema.productionBatchItems.dramaId, dramaId),
          eq(schema.productionBatchItems.novelId, novelId),
        )).limit(1)
      if (!item) return notFound(c, '计划执行结果不存在')
    } catch (err) {
      if (err instanceof ProjectAccessError) return notFound(c, '计划执行结果不存在')
      throw err
    }
    return success(c, {
      replayed: true, drama_id: dramaId, batch_id: batchId,
      novel_id: novelId, status: 'already_executed',
    })
  }

  // 阈值口径留痕（超阈强确认记入任务日志；审计由 audit 中间件对 POST 自动覆盖）
  const [u] = await db.select({ threshold: schema.users.agentConfirmThreshold })
    .from(schema.users).where(and(eq(schema.users.id, user.id)))
  const threshold = u?.threshold ?? 10
  const overThreshold = typeof plan.estimated_cost === 'number' && plan.estimated_cost > threshold
  if (overThreshold) {
    logTaskStart('AgentChat', 'director-execute', {
      sessionId: owned.id, userId: user.id, messageId,
      note: `超阈值强确认：¥${plan.estimated_cost} > ¥${threshold}`,
    })
  }

  // ④ 执行编排（写库唯一发生在 director-executor 内）
  const result = await executePlan(purePlan, user.id, c.get('workspace'))
  if (!result.ok) {
    await appendMessage(owned, 'system', `计划执行失败：${result.error}（可修改计划后重试）`)
    return badRequest(c, result.error || '计划执行失败')
  }

  const execution = {
    batch_id: result.batch_id, drama_id: result.drama_id, novel_id: result.novel_id,
    executed_at: new Date().toISOString(), over_threshold: overThreshold,
  }
  await markMessageExecuted(msg.id, msg.planJson as string, result.drama_id!, execution)
  await appendMessage(owned, 'system', `批次 #${result.batch_id} 已启动：项目「${purePlan.title}」进入生产，可在生产编排页跟踪进度。`, {
    dramaId: result.drama_id,
  })

  return success(c, {
    drama_id: result.drama_id, novel_id: result.novel_id, batch_id: result.batch_id,
    status: 'running', over_threshold: overThreshold,
  })
})

export default app
