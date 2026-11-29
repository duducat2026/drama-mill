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
 * U2 三层主体资产库服务：
 * - 三层列表 unionAll（项目行 / 用户主体行 / 官方主体行）+ 跨维搜索 + 文件夹 + 回收站 + SQL 分页
 * - 存为主体（项目行 → 主体行复制）
 * - 引入项目（drama_asset_refs 引用行 upsert，不复制文件）
 * - 回收站恢复 / 彻底删除；主体行归属校验（跨用户 404 纪律对齐 U1）
 */
import { and, count, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { db, getInsertId, schema } from '../db/index.js'
import { OwnershipError } from './ownership.js'
import { getProjectAssetForActor, getProjectForActor, visibleDramaIds } from './project-access.js'
import { isWorkspaceManager, workspacesEnabled, type ProjectActor } from '../utils/workspace-scope.js'

export type AssetType = 'character' | 'scene' | 'prop'
const ASSET_TYPES: AssetType[] = ['character', 'scene', 'prop']

export function isAssetType(v: unknown): v is AssetType {
  return typeof v === 'string' && (ASSET_TYPES as string[]).includes(v)
}

/** 三表同构映射：drizzle 表对象 + 名称/检索列（scenes 用 location 当名称） */
function tableOf(type: AssetType) {
  if (type === 'character') {
    return { table: schema.characters, nameCol: schema.characters.name, searchCols: [schema.characters.name, schema.characters.appearance, schema.characters.description], catCol: schema.characters.role }
  }
  if (type === 'scene') {
    return { table: schema.scenes, nameCol: schema.scenes.location, searchCols: [schema.scenes.location, schema.scenes.prompt, schema.scenes.lighting], catCol: schema.scenes.time }
  }
  return { table: schema.props, nameCol: schema.props.name, searchCols: [schema.props.name, schema.props.description, schema.props.type], catCol: schema.props.type }
}

export interface LibraryQuery {
  scope?: string      // project | subject | official | all
  type?: string
  folder?: string
  q?: string
  trash?: boolean
  dramaId?: number    // scope=project/all 时的项目过滤
  page: number
  pageSize: number
}

/** 每类型 × 每层一个 UNION 分支：归属过滤全部下推 SQL，绝不在内存过滤 */
function buildDefs(actor: ProjectActor, query: LibraryQuery, projectIds: Set<number>) {
  const types = (query.type && isAssetType(query.type) ? [query.type] : ASSET_TYPES) as AssetType[]
  const defs: { query: any; countQuery: () => Promise<any> }[] = []
  const scope = query.scope || 'subject'
  const subjectCond = (table: any) => workspacesEnabled()
    ? actor.workspace ? eq(table.workspaceId, actor.workspace.id) : sql`1 = 0`
    : eq(table.userId, actor.user.id)
  const projectCond = (table: any) => projectIds.size
    ? and(inArray(table.dramaId, [...projectIds]), query.dramaId ? eq(table.dramaId, query.dramaId) : undefined)
    : sql`1 = 0`
  for (const type of types) {
    const { table, nameCol, searchCols, catCol } = tableOf(type)
    const alive = query.trash ? isNotNull(table.deletedAt) : isNull(table.deletedAt)
    const kw = query.q
      ? or(...searchCols.map((col) => sql`LOWER(${col}) LIKE ${`%${query.q!.toLowerCase()}%`}`))
      : undefined
    const folderCond = query.folder ? eq(table.folder, query.folder) : undefined
    // layer 字面量供前端渲染来源角标；三列口径统一别名（id/name 在 UNION 尾部排序与卡片都要用）
    const proj = (layer: string) => ({
      id: table.id, name: nameCol, category: catCol, imageUrl: table.imageUrl, localPath: table.localPath,
      origin: table.origin, folder: table.folder, dramaId: table.dramaId, userId: table.userId,
      createdAt: table.createdAt, assetType: sql<string>`${type}`.as('asset_type'), layer: sql<string>`${layer}`.as('layer'),
    })
    const push = (layer: string, cond: any) => {
      const where = and(alive, cond, kw, folderCond)
      defs.push({
        query: db.select(proj(layer)).from(table).where(where),
        countQuery: () => db.select({ c: count() }).from(table).where(where),
      })
    }
    if (scope === 'project') push('project', projectCond(table))
    else if (scope === 'official') push('official', and(isNull(table.dramaId), isNull(table.userId), eq(table.origin, 'official')))
    else if (scope === 'all') {
      push('subject', and(isNull(table.dramaId), subjectCond(table)))
      push('official', and(isNull(table.dramaId), isNull(table.userId), eq(table.origin, 'official')))
      push('project', projectCond(table))
    } else push('subject', and(isNull(table.dramaId), subjectCond(table)))
  }
  return defs
}

/** 三层聚合列表：UNION ALL + 整库排序分页交给 MySQL（admin/assets.ts 同款拼法） */
export async function listAssetLibrary(actor: ProjectActor, query: LibraryQuery) {
  const needsProjects = query.scope === 'project' || query.scope === 'all'
  const projectIds = needsProjects ? await visibleDramaIds(actor) : new Set<number>()
  const defs = buildDefs(actor, query, projectIds)
  if (!defs.length) return { total: 0, page: query.page, page_size: query.pageSize, items: [] }
  let unioned: any = defs[0].query
  for (let i = 1; i < defs.length; i++) unioned = unioned.unionAll(defs[i].query)
  const [rows, counts] = await Promise.all([
    unioned.orderBy(sql`created_at DESC, id DESC`).limit(query.pageSize).offset((query.page - 1) * query.pageSize),
    Promise.all(defs.map((d) => d.countQuery())),
  ])
  const total = counts.reduce((sum, r: any[]) => sum + Number(r[0]?.c || 0), 0)
  const items = rows as any[]
  // 造型数只对当页行按类型点查合并（避免 UNION 内相关子查询拖慢整表）
  await attachStyleCounts(items)
  return { total, page: query.page, page_size: query.pageSize, items }
}

async function attachStyleCounts(items: any[]) {
  for (const type of ASSET_TYPES) {
    const ids = [...new Set(items.filter((i) => i.asset_type === type || i.assetType === type).map((i) => i.id))]
    if (!ids.length) continue
    const rows = await db
      .select({ assetId: schema.assetStyles.assetId, c: count() })
      .from(schema.assetStyles)
      .where(and(eq(schema.assetStyles.assetType, type), inArray(schema.assetStyles.assetId, ids), isNull(schema.assetStyles.deletedAt)))
      .groupBy(schema.assetStyles.assetId)
    const map = new Map(rows.map((r) => [r.assetId, r.c]))
    for (const it of items) if ((it.asset_type || it.assetType) === type) it.style_count = map.get(it.id) || 0
  }
}

/** 工作室主体引用：官方行全局只读；私有行必须属于当前工作室，编辑另要求管理者/创建者。 */
export async function getSubjectForActor(
  type: AssetType,
  id: number,
  actor: ProjectActor,
  capability: 'view' | 'edit' = 'view',
  includeDeleted = false,
) {
  const { table } = tableOf(type)
  const [row] = await db.select().from(table).where(eq(table.id, id))
  if (!row || row.dramaId != null || (!includeDeleted && row.deletedAt)) throw new OwnershipError(404, '主体不存在')
  if (row.userId == null && row.origin === 'official') {
    if (capability === 'edit') throw new OwnershipError(403, '官方主体不可编辑')
    return row
  }
  if (!workspacesEnabled()) {
    if (row.userId !== actor.user.id) throw new OwnershipError(404, '主体不存在')
    return row
  }
  if (!actor.workspace || row.workspaceId !== actor.workspace.id) throw new OwnershipError(404, '主体不存在')
  if (capability === 'edit' && !isWorkspaceManager(actor.workspace.role) && row.userId !== actor.user.id) {
    throw new OwnershipError(404, '主体不存在')
  }
  return row
}

/** 生图请求 source_asset_id 守门：只允许当前工作室可见主体或官方主体；未传返回 undefined */
export async function resolveSourceSubjectId(type: AssetType, raw: unknown, actor: ProjectActor): Promise<number | undefined> {
  const id = Number(raw) || 0
  if (!id) return undefined
  await getSubjectForActor(type, id, actor)
  return id
}

/** 存为主体：项目行复制为主体行（origin=created），图像文件路径共用不复制大文件 */
export async function saveAsSubject(actor: ProjectActor, type: AssetType, projectRowId: number) {
  const { table } = tableOf(type)
  const src = await getProjectAssetForActor(type, projectRowId, actor, 'edit')
  const now = new Date().toISOString()
  const values: Record<string, unknown> = {
    dramaId: null, userId: actor.user.id, workspaceId: actor.workspace?.id ?? null, origin: 'created', isPublic: false,
    officialKey: null, folder: null, createdAt: now, updatedAt: now, deletedAt: null,
  }
  for (const [k, v] of Object.entries(src)) {
    if (k === 'id' || k === 'episodeId' || k in values || (tableOf(type).table as any)[k] === undefined) continue
    values[k] = v
  }
  const res = await db.insert(table).values(values as any)
  return { id: getInsertId(res) }
}

/** 引入项目：主体行 → drama_asset_refs 引用行 upsert（引用不复制图像文件） */
export async function importToDrama(actor: ProjectActor, dramaId: number, type: AssetType, subjectId: number) {
  await getProjectForActor(actor, dramaId, 'edit')
  const row = await getSubjectForActor(type, subjectId, actor)
  const origin = row.userId == null ? 'official' : 'user'
  const [existing] = await db.select({ id: schema.dramaAssetRefs.id })
    .from(schema.dramaAssetRefs)
    .where(and(eq(schema.dramaAssetRefs.dramaId, dramaId), eq(schema.dramaAssetRefs.assetType, type), eq(schema.dramaAssetRefs.assetId, subjectId)))
  if (existing) return { ref_id: existing.id, duplicated: true }
  const res = await db.insert(schema.dramaAssetRefs).values({
    dramaId, assetType: type, assetId: subjectId, origin, createdAt: new Date().toISOString(),
  }).onDuplicateKeyUpdate({ set: { origin: sql`VALUES(origin)` } })
  return { ref_id: getInsertId(res), duplicated: false }
}

/** 主体行复制为项目行（U2 引入链：角色引用在项目内建档，图像路径共用不复制文件） */
export async function copySubjectIntoDrama(type: AssetType, subjectId: number, dramaId: number, workspaceId?: number) {
  const { table } = tableOf(type)
  const [src] = await db.select().from(table).where(eq(table.id, subjectId))
  if (!src || src.dramaId != null || src.deletedAt) throw new OwnershipError(404, '主体不存在')
  const now = new Date().toISOString()
  const values: Record<string, unknown> = { dramaId, workspaceId: workspaceId ?? null, userId: null, origin: 'imported', officialKey: null, createdAt: now, updatedAt: now, deletedAt: null }
  for (const [k, v] of Object.entries(src)) {
    if (k === 'id' || k in values || (table as any)[k] === undefined) continue
    values[k] = v
  }
  const res = await db.insert(table).values(values as any)
  return { id: getInsertId(res) }
}

/** 回收站恢复：管理者或主体创建者可恢复 */
export async function restoreSubject(actor: ProjectActor, type: AssetType, id: number) {
  const { table } = tableOf(type)
  const row = await getSubjectForActor(type, id, actor, 'edit', true)
  if (!row.deletedAt) throw new OwnershipError(400, '主体不在回收站')
  await db.update(table).set({ deletedAt: null, updatedAt: new Date().toISOString() }).where(eq(table.id, id))
  return { restored: true }
}

/** 彻底删除：软删行走硬清理（行 + 造型 + 项目引用），未进回收站的主体行不允许硬删 */
export async function purgeSubject(actor: ProjectActor, type: AssetType, id: number) {
  const { table } = tableOf(type)
  const row = await getSubjectForActor(type, id, actor, 'edit', true)
  if (!row.deletedAt) throw new OwnershipError(400, '只能彻底删除回收站中的可管理主体')
  await db.delete(table).where(eq(table.id, id))
  await db.delete(schema.assetStyles).where(and(eq(schema.assetStyles.assetType, type), eq(schema.assetStyles.assetId, id)))
  await db.delete(schema.dramaAssetRefs).where(and(eq(schema.dramaAssetRefs.assetType, type), eq(schema.dramaAssetRefs.assetId, id)))
  return { purged: true }
}

/** 主体软删（进回收站）：管理者或主体创建者可删除 */
export async function softDeleteSubject(actor: ProjectActor, type: AssetType, id: number) {
  const { table } = tableOf(type)
  await getSubjectForActor(type, id, actor, 'edit')
  const now = new Date().toISOString()
  await db.update(table).set({ deletedAt: now, updatedAt: now }).where(eq(table.id, id))
  return { deleted: true }
}

/** 文件夹列表（去重，供筛选下拉） */
export async function listSubjectFolders(actor: ProjectActor) {
  const out: string[] = []
  for (const type of ASSET_TYPES) {
    const { table } = tableOf(type)
    const ownerCond = workspacesEnabled()
      ? actor.workspace ? eq(table.workspaceId, actor.workspace.id) : sql`1 = 0`
      : eq(table.userId, actor.user.id)
    const rows = await db.select({ folder: table.folder })
      .from(table)
      .where(and(isNull(table.dramaId), ownerCond, isNull(table.deletedAt), isNotNull(table.folder)))
    for (const r of rows) if (r.folder && !out.includes(r.folder)) out.push(r.folder)
  }
  return out
}
