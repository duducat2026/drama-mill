/**
 * Drama Mill — AI 短剧生成平台
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */
/*
 * Drama Mill — 任务路由共享层：归属校验 + 诊断字段解析
 */

import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { ownedDramaIds, OwnershipError } from '../services/ownership.js'
import { aiConfigBrief } from '../services/ai-config-redaction.js'
import { getProjectForActor, noProjectsCondition, visibleDramaIds } from '../services/project-access.js'
import { workspacesEnabled, type ProjectActor, type ProjectCapability } from '../utils/workspace-scope.js'

export type TaskType = 'image' | 'video'

/** 任务归属：项目任务按项目能力校验；无项目任务只归操作者本人。 */
export async function getTaskOwned(id: number, actor: ProjectActor, capability: ProjectCapability = 'view') {
  const [row] = await db.select().from(schema.sysTask).where(eq(schema.sysTask.id, id))
  if (!row) throw new OwnershipError(404, '任务不存在')
  if (row.dramaId) {
    if (workspacesEnabled() && row.workspaceId != null && row.workspaceId !== actor.workspace?.id) {
      throw new OwnershipError(404, '任务不存在')
    }
    await getProjectForActor(actor, row.dramaId, capability)
  } else if (workspacesEnabled()) {
    if (!actor.workspace || row.workspaceId !== actor.workspace.id || row.userId !== actor.user.id) {
      throw new OwnershipError(404, '任务不存在')
    }
  } else if (row.userId != null && row.userId !== actor.user.id) {
    throw new OwnershipError(404, '任务不存在')
  }
  if (!row.dramaId && row.userId == null) throw new OwnershipError(404, '任务不存在')
  return row
}

/** 列表作用域：团队按工作室 + 项目授权；关闭工作室时保持旧个人语义。 */
export async function taskListScope(actor: ProjectActor) {
  if (!workspacesEnabled()) {
    const dramaIds = await ownedDramaIds(actor.user)
    const ownCond = and(isNull(schema.sysTask.dramaId), eq(schema.sysTask.userId, actor.user.id))
    return {
      dramaIds,
      condition: dramaIds.size ? or(inArray(schema.sysTask.dramaId, [...dramaIds]), ownCond) : ownCond,
    }
  }
  if (!actor.workspace) throw new OwnershipError(403, '工作室权限已失效')
  const dramaIds = await visibleDramaIds(actor)
  const projectCond = dramaIds.size
    ? inArray(schema.sysTask.dramaId, [...dramaIds])
    : noProjectsCondition()
  const ownCond = and(isNull(schema.sysTask.dramaId), eq(schema.sysTask.userId, actor.user.id))
  return {
    dramaIds,
    condition: and(eq(schema.sysTask.workspaceId, actor.workspace.id), or(projectCond, ownCond)),
  }
}

/** 提交前同时校验项目编辑能力与子资源所属项目，堵住组合 ID 越权。 */
export async function assertTaskInputForActor(body: any, actor: ProjectActor) {
  const dramaId = Number(body.drama_id)
  if (!dramaId) throw new OwnershipError(400, 'drama_id is required')
  await getProjectForActor(actor, dramaId, 'edit')
  const sameProject = (rowDramaId: number | null | undefined, label: string) => {
    if (rowDramaId !== dramaId) throw new OwnershipError(400, `${label} 不属于该项目`)
  }
  if (body.storyboard_id) {
    const [sb] = await db.select({ episodeId: schema.storyboards.episodeId, deletedAt: schema.storyboards.deletedAt })
      .from(schema.storyboards).where(eq(schema.storyboards.id, Number(body.storyboard_id))).limit(1)
    if (!sb || sb.deletedAt) throw new OwnershipError(404, '分镜不存在')
    const [episode] = await db.select({ dramaId: schema.episodes.dramaId })
      .from(schema.episodes).where(eq(schema.episodes.id, sb.episodeId)).limit(1)
    if (!episode) throw new OwnershipError(404, '分镜不存在')
    sameProject(episode.dramaId, '分镜')
  }
  for (const [field, table, label] of [
    ['character_id', schema.characters, '角色'],
    ['scene_id', schema.scenes, '场景'],
    ['prop_id', schema.props, '道具'],
  ] as const) {
    if (!body[field]) continue
    const [row] = await db.select({ dramaId: table.dramaId, deletedAt: table.deletedAt })
      .from(table).where(eq(table.id, Number(body[field]))).limit(1)
    if (!row || row.deletedAt || row.dramaId == null) throw new OwnershipError(404, `${label}不存在`)
    sameProject(row.dramaId, label)
  }
}

/** 任务 params / metadata 等 JSON 文本列：解析失败一律当空对象，诊断接口不该因脏数据报错 */
export function parseJsonField(raw: string | null | undefined): Record<string, any> {
  if (!raw) return {}
  try {
    const v = JSON.parse(raw)
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

export function toMs(v: string | null | undefined): number {
  return v ? Date.parse(v) : NaN
}

/** 诊断用的配置上下文：定位「这次到底用的哪份配置/哪个 Key/哪个地址」，密钥仅回掩码 */
export async function loadTaskConfigBrief(configId: number, expectedUserId?: number | null, expectedWorkspaceId?: number | null) {
  const [cfg] = await db.select().from(schema.aiServiceConfigs).where(
    workspacesEnabled() && expectedWorkspaceId != null
      ? and(eq(schema.aiServiceConfigs.id, configId), eq(schema.aiServiceConfigs.workspaceId, expectedWorkspaceId))
      : expectedUserId == null
        ? eq(schema.aiServiceConfigs.id, configId)
        : and(eq(schema.aiServiceConfigs.id, configId), eq(schema.aiServiceConfigs.userId, expectedUserId)),
  )
  if (!cfg) return { id: configId, name: '', provider: '', base_url: '', api_key_masked: '', is_active: false, missing: true }
  return aiConfigBrief(cfg)
}
