/*
 * Drama Mill — AI 短剧生成平台
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */
import { randomUUID } from 'node:crypto'
import { and, asc, count, desc, eq, isNull, or } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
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

export async function listCanvases(principal: CanvasPrincipal, limit = 50) {
  const rows = await db.select().from(schema.canvasDocuments).where(and(
    eq(schema.canvasDocuments.userId, principal.userId), canvasScope(principal), isNull(schema.canvasDocuments.deletedAt),
  )).orderBy(desc(schema.canvasDocuments.updatedAt)).limit(Math.max(1, Math.min(limit, 100)))
  return rows.map(row => canvasSummaryDto(row, graphOf(row)))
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
    graphHash: canvasGraphHash(graph), createdAt: timestamp, updatedAt: timestamp,
  }
  await db.insert(schema.canvasDocuments).values(values)
  return detail(values as CanvasRow)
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
  return db.transaction(async tx => {
    const [row] = await tx.select().from(schema.canvasDocuments)
      .where(eq(schema.canvasDocuments.id, id)).limit(1).for('update')
    if (!ownsCanvas(row, principal)) canvasNotFound()
    if (row.revision !== revision) revisionConflict()
    await tx.update(schema.canvasDocuments).set({ deletedAt: now() }).where(eq(schema.canvasDocuments.id, id))
    return { deleted: true }
  })
}
