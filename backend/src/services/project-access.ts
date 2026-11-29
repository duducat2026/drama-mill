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

/** 项目 view/edit/manage 统一授权；未授权一律 404，membership 失效由中间件返回 403。 */
import { and, eq, getTableColumns, inArray, isNull, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import {
  isWorkspaceManager, roleCanManageProjects, workspacesEnabled,
  type ProjectActor, type ProjectCapability,
} from '../utils/workspace-scope.js'

export class ProjectAccessError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// 高频鉴权只取状态列，正文 MEDIUMTEXT 仅单集详情按需加载。
const { content: _content, scriptContent: _scriptContent, ...episodeLightCols } = getTableColumns(schema.episodes)

export async function getProjectForActor(actor: ProjectActor, dramaId: number, capability: ProjectCapability = 'view') {
  const [drama] = await db.select().from(schema.dramas).where(eq(schema.dramas.id, dramaId)).limit(1)
  if (!drama || drama.deletedAt) throw new ProjectAccessError(404, '项目不存在')
  if (!workspacesEnabled()) {
    if (drama.userId !== actor.user.id) throw new ProjectAccessError(404, '项目不存在')
    return drama
  }
  const workspace = actor.workspace
  if (!workspace) throw new ProjectAccessError(403, '工作室权限已失效')
  if (drama.workspaceId !== workspace.id) throw new ProjectAccessError(404, '项目不存在')
  if (roleCanManageProjects(workspace.role)) return drama

  const [grant] = await db.select().from(schema.projectGrants).where(and(
    eq(schema.projectGrants.dramaId, dramaId),
    eq(schema.projectGrants.granteeUserId, actor.user.id),
    eq(schema.projectGrants.workspaceId, workspace.id),
    isNull(schema.projectGrants.revokedAt),
  )).limit(1)
  const canView = grant?.canView === true
  const allowed = canView && (capability === 'view' || (capability === 'edit' ? grant?.canEdit === true : grant?.canManage === true))
  if (!grant || !allowed) throw new ProjectAccessError(404, '项目不存在')
  return drama
}

async function findLiveEpisode(episodeId: number) {
  const [episode] = await db.select(episodeLightCols).from(schema.episodes).where(eq(schema.episodes.id, episodeId)).limit(1)
  if (!episode || episode.deletedAt) throw new ProjectAccessError(404, '剧集不存在')
  return episode
}

/** 单集详情专用：只有需要正文时才读取 MEDIUMTEXT 全列。 */
export async function getEpisodeFullForActor(actor: ProjectActor, episodeId: number, capability: ProjectCapability = 'view') {
  const [episode] = await db.select().from(schema.episodes).where(eq(schema.episodes.id, episodeId)).limit(1)
  if (!episode || episode.deletedAt) throw new ProjectAccessError(404, '剧集不存在')
  await getProjectForActor(actor, episode.dramaId, capability)
  return episode
}

export async function getEpisodeForActor(actor: ProjectActor, episodeId: number, capability: ProjectCapability = 'view') {
  const episode = await findLiveEpisode(episodeId)
  await getProjectForActor(actor, episode.dramaId, capability)
  return episode
}

export async function getEpisodeProjectForActor(actor: ProjectActor, episodeId: number, capability: ProjectCapability = 'view') {
  const ep = await findLiveEpisode(episodeId)
  const drama = await getProjectForActor(actor, ep.dramaId, capability)
  return { ep, drama }
}

/** 剧集项目一致性 + 项目能力校验；不传 dramaId 时用于按剧集 ID 鉴权。 */
export async function assertEpisodeForActor(
  actor: ProjectActor,
  episodeId: number,
  dramaId?: number,
  capability: ProjectCapability = 'view',
) {
  const episode = await findLiveEpisode(episodeId)
  if (dramaId !== undefined && episode.dramaId !== dramaId) {
    throw new ProjectAccessError(400, 'episode 不属于该项目')
  }
  await getProjectForActor(actor, episode.dramaId, capability)
  return episode
}

export async function getStoryboardForActor(actor: ProjectActor, storyboardId: number, capability: ProjectCapability = 'view') {
  const [row] = await db.select().from(schema.storyboards).where(eq(schema.storyboards.id, storyboardId)).limit(1)
  if (!row || row.deletedAt) throw new ProjectAccessError(404, '分镜不存在')
  const episode = await findLiveEpisode(row.episodeId)
  await getProjectForActor(actor, episode.dramaId, capability)
  return row
}

export type ProjectAssetType = 'character' | 'scene' | 'prop'
type ProjectAssetRow<T extends ProjectAssetType> = T extends 'character'
  ? typeof schema.characters.$inferSelect & { dramaId: number }
  : T extends 'scene' ? typeof schema.scenes.$inferSelect & { dramaId: number }
    : typeof schema.props.$inferSelect & { dramaId: number }

/** 项目资产统一鉴权：资产必须未删除且通过所属项目的能力校验。 */
export async function getProjectAssetForActor<T extends ProjectAssetType>(
  type: T,
  id: number,
  actor: ProjectActor,
  capability: ProjectCapability = 'view',
): Promise<ProjectAssetRow<T>> {
  const table = type === 'character' ? schema.characters : type === 'scene' ? schema.scenes : schema.props
  const [row] = await db.select().from(table).where(eq(table.id, id)).limit(1)
  if (!row || row.dramaId == null || row.deletedAt) throw new ProjectAccessError(404, '资产不存在')
  await getProjectForActor(actor, row.dramaId, capability)
  return row as ProjectAssetRow<T>
}

/** 列表用的可访问项目 ID；关闭工作室时保留个人语义。 */
export async function visibleDramaIds(actor: ProjectActor, capability: ProjectCapability = 'view'): Promise<Set<number>> {
  const conditions = [isNull(schema.dramas.deletedAt)]
  if (!workspacesEnabled()) {
    conditions.push(eq(schema.dramas.userId, actor.user.id))
  } else {
    if (!actor.workspace) return new Set()
    conditions.push(eq(schema.dramas.workspaceId, actor.workspace.id))
    if (!isWorkspaceManager(actor.workspace.role)) {
      const allowed = await accessibleDramaIds(actor, capability)
      if (!allowed?.size) return new Set()
      conditions.push(inArray(schema.dramas.id, [...allowed]))
    }
  }
  const rows = await db.select({ id: schema.dramas.id }).from(schema.dramas).where(and(...conditions))
  return new Set(rows.map(row => row.id))
}

/** null 表示工作室 owner/admin 可看全部；否则为 member 的授权项目集合。 */
export async function accessibleDramaIds(actor: ProjectActor, capability: ProjectCapability = 'view'): Promise<Set<number> | null> {
  if (!workspacesEnabled() || !actor.workspace) return null
  if (isWorkspaceManager(actor.workspace.role)) return null
  const capabilityColumn = capability === 'manage' ? schema.projectGrants.canManage : capability === 'edit' ? schema.projectGrants.canEdit : schema.projectGrants.canView
  const rows = await db.select({ id: schema.projectGrants.dramaId }).from(schema.projectGrants).where(and(
    eq(schema.projectGrants.workspaceId, actor.workspace.id),
    eq(schema.projectGrants.granteeUserId, actor.user.id),
    eq(capabilityColumn, true),
    eq(schema.projectGrants.canView, true),
    isNull(schema.projectGrants.revokedAt),
  ))
  return new Set(rows.map(r => r.id))
}

export interface ProjectAccessSummary {
  can_view: boolean
  can_edit: boolean
  can_manage: boolean
}

const FULL_PROJECT_ACCESS: ProjectAccessSummary = { can_view: true, can_edit: true, can_manage: true }
const NO_PROJECT_ACCESS: ProjectAccessSummary = { can_view: false, can_edit: false, can_manage: false }

/** 项目列表一次聚合当前用户能力；member 的 edit/manage 均以有效 view 授权为前提。 */
export async function projectAccessForDramas(actor: ProjectActor, dramaIds: number[]): Promise<Map<number, ProjectAccessSummary>> {
  const access = new Map<number, ProjectAccessSummary>(dramaIds.map(id => [id, NO_PROJECT_ACCESS]))
  if (!dramaIds.length) return access
  if (!workspacesEnabled() || !actor.workspace || isWorkspaceManager(actor.workspace.role)) {
    for (const id of dramaIds) access.set(id, FULL_PROJECT_ACCESS)
    return access
  }
  const grants = await db.select({
    dramaId: schema.projectGrants.dramaId,
    canView: schema.projectGrants.canView,
    canEdit: schema.projectGrants.canEdit,
    canManage: schema.projectGrants.canManage,
  }).from(schema.projectGrants).where(and(
    eq(schema.projectGrants.workspaceId, actor.workspace.id),
    eq(schema.projectGrants.granteeUserId, actor.user.id),
    inArray(schema.projectGrants.dramaId, dramaIds),
    isNull(schema.projectGrants.revokedAt),
  ))
  for (const grant of grants) {
    const canView = grant.canView === true
    access.set(grant.dramaId, {
      can_view: canView,
      can_edit: canView && grant.canEdit === true,
      can_manage: canView && grant.canManage === true,
    })
  }
  return access
}

/** 批次访问要求全部条目项目具备同一能力；任一条目越权则整批不可见。 */
export async function getBatchForActor(actor: ProjectActor, batchId: number, capability: ProjectCapability = 'view') {
  const [batch] = await db.select().from(schema.productionBatches)
    .where(and(eq(schema.productionBatches.id, batchId), isNull(schema.productionBatches.deletedAt))).limit(1)
  if (!batch) return null
  if (!workspacesEnabled()) {
    if (batch.userId !== actor.user.id) return null
  } else if (!actor.workspace || batch.workspaceId !== actor.workspace.id) return null

  const items = await db.select({ dramaId: schema.productionBatchItems.dramaId, novelId: schema.productionBatchItems.novelId })
    .from(schema.productionBatchItems).where(eq(schema.productionBatchItems.batchId, batchId))
  if (!items.length) return batch
  const dramaIds = [...new Set(items.map(item => item.dramaId))]
  const novelIds = [...new Set(items.map(item => item.novelId))]
  const [dramas, novels] = await Promise.all([
    db.select().from(schema.dramas).where(inArray(schema.dramas.id, dramaIds)),
    db.select().from(schema.novels).where(inArray(schema.novels.id, novelIds)),
  ])
  const dramaMap = new Map(dramas.map(drama => [drama.id, drama]))
  const novelMap = new Map(novels.map(novel => [novel.id, novel]))
  const allowed = workspacesEnabled() ? await accessibleDramaIds(actor, capability) : null
  for (const item of items) {
    const drama = dramaMap.get(item.dramaId)
    const novel = novelMap.get(item.novelId)
    if (!drama || drama.deletedAt || !novel || novel.deletedAt || novel.dramaId !== item.dramaId) return null
    if (!workspacesEnabled()) {
      if (drama.userId !== actor.user.id || novel.userId !== actor.user.id) return null
    } else {
      if (!actor.workspace || drama.workspaceId !== actor.workspace.id || novel.workspaceId !== actor.workspace.id) return null
      if (allowed !== null && !allowed.has(item.dramaId)) return null
    }
  }
  return batch
}

export function noProjectsCondition() {
  return sql`1 = 0`
}

export async function getNovelForActor(actor: ProjectActor, novelId: number, capability: ProjectCapability = 'view') {
  const [row] = await db.select().from(schema.novels).where(eq(schema.novels.id, novelId)).limit(1)
  if (!row || row.deletedAt) throw new ProjectAccessError(404, '小说不存在')
  if (!workspacesEnabled()) {
    if (row.userId !== actor.user.id) throw new ProjectAccessError(404, '小说不存在')
    return row
  }
  if (!actor.workspace || row.workspaceId !== actor.workspace.id) throw new ProjectAccessError(404, '小说不存在')
  if (row.dramaId) await getProjectForActor(actor, row.dramaId, capability)
  if (!row.dramaId && capability !== 'view' && !isWorkspaceManager(actor.workspace.role) && row.userId !== actor.user.id) {
    throw new ProjectAccessError(404, '小说不存在')
  }
  return row
}

export async function bumpProjectAccessVersion(dramaId: number) {
  await db.update(schema.dramas)
    .set({ accessVersion: sql`access_version + 1`, updatedAt: new Date().toISOString() })
    .where(eq(schema.dramas.id, dramaId))
}

export async function grantFullProjectToCreator(dramaId: number, workspaceId: number, userId: number) {
  const [drama] = await db.select({ workspaceId: schema.dramas.workspaceId, deletedAt: schema.dramas.deletedAt })
    .from(schema.dramas).where(eq(schema.dramas.id, dramaId)).limit(1)
  if (!drama || drama.deletedAt || drama.workspaceId !== workspaceId) {
    throw new ProjectAccessError(404, '项目不存在')
  }
  const [membership] = await db.select({ id: schema.workspaceMemberships.id }).from(schema.workspaceMemberships).where(and(
    eq(schema.workspaceMemberships.workspaceId, workspaceId),
    eq(schema.workspaceMemberships.userId, userId),
    eq(schema.workspaceMemberships.status, 'active'),
  )).limit(1)
  if (!membership) throw new ProjectAccessError(403, '工作室权限已失效')
  const ts = new Date().toISOString()
  await db.insert(schema.projectGrants).values({
    workspaceId, dramaId, granteeUserId: userId, canView: true, canEdit: true, canManage: true,
    grantedBy: userId, createdAt: ts, updatedAt: ts,
  }).onDuplicateKeyUpdate({ set: { canView: true, canEdit: true, canManage: true, revokedAt: null, updatedAt: ts } })
}
