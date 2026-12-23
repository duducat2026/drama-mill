/*
 * Drama Mill — AI 短剧生成平台
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */
import { randomUUID } from 'node:crypto'
import { and, asc, count, desc, eq, inArray, isNull, like, or } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { assertCanvasIdle, canvasJobs, purgeCanvasOutputFiles } from './canvas-cleanup.js'
import { CanvasError, canvasNotFound, invalidCanvas, revisionConflict } from './canvas-errors.js'
import { canvasDetailDto, canvasSummaryDto, type CanvasRow } from './canvas-dto.js'
import {
  canvasGraphHash, emptyCanvasGraph, validateCanvasGraph, type CanvasGraph,
} from './canvas-validation.js'

export interface CanvasPrincipal {
  userId: number
  workspaceId: number | null
  workspaceType: 'personal' | 'team' | null
}

export function canvasScope(principal: CanvasPrincipal) {
  if (principal.workspaceId == null) return isNull(schema.canvasDocuments.workspaceId)
  return principal.workspaceType === 'personal'
    ? or(eq(schema.canvasDocuments.workspaceId, principal.workspaceId), isNull(schema.canvasDocuments.workspaceId))!
    : eq(schema.canvasDocuments.workspaceId, principal.workspaceId)
}

export function ownsCanvas(row: CanvasRow | undefined, principal: CanvasPrincipal): row is CanvasRow {
  if (!row || row.deletedAt || row.userId !== principal.userId) return false
  if (principal.workspaceId == null) return row.workspaceId == null
  if (principal.workspaceType === 'personal') return row.workspaceId == null || row.workspaceId === principal.workspaceId
  return row.workspaceId === principal.workspaceId
}

function graphOf(row: CanvasRow): CanvasGraph {
  try { return validateCanvasGraph(JSON.parse(row.graphJson)) }
  catch { throw new CanvasError(500, 'CANVAS_CORRUPTED', '画布草稿损坏') }
}

function expectedRevision(value: unknown): number {
  const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
  if (!Number.isInteger(parsed) || Number(parsed) < 1) invalidCanvas('expected_revision 无效')
  return Number(parsed)
}

async function bindings(canvasId: string) {
  return db.select().from(schema.canvasNodeBindings)
    .where(eq(schema.canvasNodeBindings.canvasId, canvasId)).orderBy(asc(schema.canvasNodeBindings.nodeId))
}

async function detail(row: CanvasRow) {
  return canvasDetailDto(row, graphOf(row), await bindings(row.id))
}

export interface CanvasListQuery {
  page?: number
  pageSize?: number
  keyword?: string
}

/** LIKE 通配符转义：检索词按字面匹配，避免 %/_ 被当通配符 */
function likeLiteral(value: string): string {
  return value.replace(/[\\%_]/g, char => `\\${char}`)
}

export async function listCanvases(principal: CanvasPrincipal, query: CanvasListQuery = {}) {
  const page = Math.max(1, Math.floor(Number(query.page) || 1))
  const pageSize = Math.max(1, Math.min(Math.floor(Number(query.pageSize) || 20), 50))
  const keyword = String(query.keyword ?? '').trim().slice(0, 80)
  const filters = [
    eq(schema.canvasDocuments.userId, principal.userId), canvasScope(principal), isNull(schema.canvasDocuments.deletedAt),
  ]
  if (keyword) filters.push(like(schema.canvasDocuments.title, `%${likeLiteral(keyword)}%`))
  const where = and(...filters)
  const [totalRow] = await db.select({ value: count() }).from(schema.canvasDocuments).where(where)
  const rows = await db.select().from(schema.canvasDocuments).where(where)
    .orderBy(desc(schema.canvasDocuments.updatedAt)).limit(pageSize).offset((page - 1) * pageSize)
  return { items: rows.map(row => canvasSummaryDto(row, graphOf(row))), total: totalRow?.value || 0, page, page_size: pageSize }
}

export async function createCanvas(principal: CanvasPrincipal, raw: unknown) {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const title = String(body.title ?? '未命名画布').trim().slice(0, 80) || '未命名画布'
  const graph = body.graph === undefined ? emptyCanvasGraph() : validateCanvasGraph(body.graph)
  const [row] = await db.select({ value: count() }).from(schema.canvasDocuments).where(and(
    eq(schema.canvasDocuments.userId, principal.userId), canvasScope(principal), isNull(schema.canvasDocuments.deletedAt),
  ))
  if ((row?.value || 0) >= 100) throw new CanvasError(409, 'CANVAS_LIMIT', '每个工作室最多 100 个画布')
  const timestamp = now()
  const values = {
    id: randomUUID(), userId: principal.userId, workspaceId: principal.workspaceId,
    title, schemaVersion: 1, revision: 1, graphJson: JSON.stringify(graph),
    graphHash: canvasGraphHash(graph), isTutorial: 0, createdAt: timestamp, updatedAt: timestamp,
  }
  await db.insert(schema.canvasDocuments).values(values)
  return detail(values as CanvasRow)
}

/** 官方教程画布：每用户+工作室幂等初始化——已有则原样返回（用户可自由编辑自己的副本），没有才用内置模板建一份 */
export async function openTutorialCanvas(principal: CanvasPrincipal, raw: unknown) {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const title = String(body.title ?? '官方教程画布').trim().slice(0, 80) || '官方教程画布'
  const graph = body.graph === undefined ? emptyCanvasGraph() : validateCanvasGraph(body.graph)
  return db.transaction(async tx => {
    const [existing] = await tx.select().from(schema.canvasDocuments).where(and(
      eq(schema.canvasDocuments.userId, principal.userId), canvasScope(principal),
      isNull(schema.canvasDocuments.deletedAt), eq(schema.canvasDocuments.isTutorial, 1),
    )).limit(1).for('update')
    if (existing) return detail(existing)
    const [quota] = await tx.select({ value: count() }).from(schema.canvasDocuments).where(and(
      eq(schema.canvasDocuments.userId, principal.userId), canvasScope(principal), isNull(schema.canvasDocuments.deletedAt),
    ))
    if ((quota?.value || 0) >= 100) throw new CanvasError(409, 'CANVAS_LIMIT', '每个工作室最多 100 个画布')
    const timestamp = now()
    const values = {
      id: randomUUID(), userId: principal.userId, workspaceId: principal.workspaceId,
      title, schemaVersion: 1, revision: 1, graphJson: JSON.stringify(graph),
      graphHash: canvasGraphHash(graph), isTutorial: 1, createdAt: timestamp, updatedAt: timestamp,
    }
    await tx.insert(schema.canvasDocuments).values(values)
    return detail(values as CanvasRow)
  })
}

export async function getCanvas(principal: CanvasPrincipal, id: string) {
  const [row] = await db.select().from(schema.canvasDocuments).where(eq(schema.canvasDocuments.id, id)).limit(1)
  if (!ownsCanvas(row, principal)) canvasNotFound()
  return detail(row)
}

export async function saveCanvasGraph(principal: CanvasPrincipal, id: string, raw: unknown) {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const expected = expectedRevision(body.expected_revision)
  const graph = validateCanvasGraph(body.graph)
  const hash = canvasGraphHash(graph)
  return db.transaction(async tx => {
    const [row] = await tx.select().from(schema.canvasDocuments)
      .where(eq(schema.canvasDocuments.id, id)).limit(1).for('update')
    if (!ownsCanvas(row, principal)) canvasNotFound()
    if (row.revision !== expected) {
      if (row.graphHash === hash) return detail(row)
      revisionConflict()
    }
    if (row.graphHash === hash) return detail(row)
    const updated = { ...row, graphJson: JSON.stringify(graph), graphHash: hash, revision: row.revision + 1, updatedAt: now() }
    await tx.update(schema.canvasDocuments).set({
      graphJson: updated.graphJson, graphHash: hash, revision: updated.revision, updatedAt: updated.updatedAt,
    }).where(eq(schema.canvasDocuments.id, id))
    return detail(updated)
  })
}

export async function renameCanvas(principal: CanvasPrincipal, id: string, raw: unknown) {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const expected = expectedRevision(body.expected_revision)
  const title = String(body.title ?? '').trim().slice(0, 80)
  if (!title) invalidCanvas('画布名称不能为空')
  return db.transaction(async tx => {
    const [row] = await tx.select().from(schema.canvasDocuments)
      .where(eq(schema.canvasDocuments.id, id)).limit(1).for('update')
    if (!ownsCanvas(row, principal)) canvasNotFound()
    if (row.revision !== expected) revisionConflict()
    if (row.title === title) return detail(row)
    const updated = { ...row, title, revision: row.revision + 1, updatedAt: now() }
    await tx.update(schema.canvasDocuments).set({ title, revision: updated.revision, updatedAt: updated.updatedAt })
      .where(eq(schema.canvasDocuments.id, id))
    return detail(updated)
  })
}

export async function deleteCanvas(principal: CanvasPrincipal, id: string, expected: unknown) {
  const revision = expectedRevision(expected)
  const outputs = await db.transaction(async tx => {
    const [row] = await tx.select().from(schema.canvasDocuments)
      .where(eq(schema.canvasDocuments.id, id)).limit(1).for('update')
    if (!ownsCanvas(row, principal)) canvasNotFound()
    if (row.revision !== revision) revisionConflict()
    // 级联清理生成产物：历史作业按 user_data 溯源（绑定只保留每节点最新一次）
    const jobs = await canvasJobs(tx, principal, id)
    const nodeBindings = await tx.select({ submissionState: schema.canvasNodeBindings.submissionState })
      .from(schema.canvasNodeBindings).where(eq(schema.canvasNodeBindings.canvasId, id))
    assertCanvasIdle(jobs, nodeBindings)
    const jobIds = jobs.map(job => job.id)
    const artifacts = jobIds.length
      ? await tx.select({ localPath: schema.openOutputs.localPath, kind: schema.openOutputs.kind })
        .from(schema.openOutputs).where(inArray(schema.openOutputs.jobId, jobIds))
      : []
    await tx.update(schema.canvasDocuments).set({ deletedAt: now() }).where(eq(schema.canvasDocuments.id, id))
    await tx.delete(schema.canvasNodeBindings).where(eq(schema.canvasNodeBindings.canvasId, id))
    if (jobIds.length) await tx.delete(schema.openOutputs).where(inArray(schema.openOutputs.jobId, jobIds))
    return artifacts
  })
  // 文件回收放在事务提交后：磁盘失败不回滚删除；作业与计费记录保留供审计
  await purgeCanvasOutputFiles(outputs, principal.userId)
  return { deleted: true }
}
