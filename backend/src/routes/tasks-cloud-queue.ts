/**
 * Drama Mill — AI 短剧生成平台
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */
/*
 * Drama Mill — GET /tasks/cloud-queue：用户侧云端排队状态处理
 */

import type { Context } from 'hono'
import { and, eq, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { badRequest, success } from '../utils/response.js'
import {
  compareLocalWithCloud,
  fetchCloudVideoTasksMulti,
  maskApiKey,
  resolveCloudQueryTarget,
} from '../services/cloud-tasks.js'
import { taskListScope } from './tasks-shared.js'
import { projectActor } from '../utils/workspace-scope.js'

/** 用本人视频配置（模型 + API-KEY）查询上游排队，与提交任务所用 Key 保持一致；
 *  仅比对本人在途任务，返回掩码后的本人配置，避免泄露主账号级信息 */
export async function handleCloudQueue(c: Context) {
  const user = c.get('user')
  const resolved = await resolveCloudQueryTarget(undefined, c.req.query('model'), user.id, c.get('workspace')?.id)
  if ('error' in resolved) {
    return badRequest(c, resolved.error.message)
  }
  const { cfg, model, models } = resolved

  // 多池聚合：配置内多个视频模型各有限流池，聚合全部池才是真实在途全貌；显式传 model 时只查单池
  const cloud = await fetchCloudVideoTasksMulti(cfg.apiKey, models)

  // 与任务列表共用工作室 + 项目授权 scope，避免 member 比对自己无权项目的云端任务
  const scope = await taskListScope(projectActor(c))
  const localRows = await db.select({
    id: schema.sysTask.id,
    taskId: schema.sysTask.taskId,
    status: schema.sysTask.status,
    model: schema.sysTask.model,
    dramaId: schema.sysTask.dramaId,
    storyboardId: schema.sysTask.storyboardId,
    updatedAt: schema.sysTask.updatedAt,
  }).from(schema.sysTask)
    .where(and(eq(schema.sysTask.type, 'video'), eq(schema.sysTask.status, 'processing'), scope.condition))
    .orderBy(sql`${schema.sysTask.id} DESC`)
    .limit(500)

  const cmp = compareLocalWithCloud(cloud.byTaskId, localRows)

  return success(c, {
    model,
    models,
    // 本人的视频配置（Key 掩码），让用户确认查询用的是自己的模型/网关
    config: { id: cfg.id, name: cfg.name, api_key_masked: maskApiKey(cfg.apiKey) },
    cloud: {
      pending_total: cloud.pending.total,
      running_total: cloud.running.total,
      truncated: cloud.pending.truncated || cloud.running.truncated,
      error: cloud.pending.error || cloud.running.error,
      by_model: cloud.byModel,
    },
    local: {
      in_flight: localRows.length,
      submitted: cmp.submittedCount,
      not_submitted: cmp.notSubmittedCount,
      matched: cmp.matched.length,
      local_only: cmp.localOnly.length,
    },
    cloud_only_total: cmp.cloudOnly.length,
    matched: cmp.matched,
    local_only: cmp.localOnly,
    generated_at: new Date().toISOString(),
  })
}
