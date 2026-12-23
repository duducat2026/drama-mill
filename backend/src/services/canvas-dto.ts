/*
 * Drama Mill — AI 短剧生成平台
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */
import type { schema } from '../db/index.js'
import type { CanvasGraph } from './canvas-validation.js'

export type CanvasRow = typeof schema.canvasDocuments.$inferSelect
export type CanvasBindingRow = typeof schema.canvasNodeBindings.$inferSelect

export function canvasSummaryDto(row: CanvasRow, graph?: CanvasGraph) {
  return {
    id: row.id,
    title: row.title,
    revision: row.revision,
    node_count: graph?.nodes.length ?? 0,
    is_tutorial: row.isTutorial === 1,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  }
}

export function canvasBindingDto(row: CanvasBindingRow) {
  return {
    node_id: row.nodeId,
    client_token: row.clientToken,
    job_id: row.jobId,
    request_hash: row.requestHash,
    input_hash: row.inputHash,
    submission_state: row.submissionState,
    error_code: row.errorCode,
    updated_at: row.updatedAt,
  }
}

export function canvasDetailDto(row: CanvasRow, graph: CanvasGraph, bindings: CanvasBindingRow[]) {
  return {
    ...canvasSummaryDto(row, graph),
    schema_version: row.schemaVersion,
    graph,
    graph_hash: row.graphHash,
    bindings: bindings.map(canvasBindingDto),
  }
}
