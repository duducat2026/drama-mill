import type { OpenJob, OpenJobKind } from '~/api/openApi'

export type CanvasNodeType = 'text' | 'image' | 'video'
export type CanvasPort = 'text' | 'prompt'

export interface CanvasViewport { x: number; y: number; zoom: number }
export interface CanvasNode {
  id: string
  type: CanvasNodeType
  label: string
  x: number
  y: number
  width: number
  height: number
  text?: string
  prompt?: string
  model?: string
  params?: Record<string, unknown>
}
export interface CanvasEdge {
  id: string
  source_node_id: string
  source_port: CanvasPort
  target_node_id: string
  target_port: CanvasPort
}
export interface CanvasGraph {
  schema_version: 1
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  viewport: CanvasViewport
}
export interface CanvasBinding {
  node_id: string
  client_token: string
  job_id: string | null
  request_hash: string | null
  input_hash: string
  submission_state: 'pending' | 'submitted' | 'failed'
  error_code: string | null
  updated_at: string
}
export interface CanvasSummary {
  id: string
  title: string
  revision: number
  node_count: number
  is_tutorial?: boolean
  created_at: string
  updated_at: string
}
export interface CanvasListResult {
  items: CanvasSummary[]
  total: number
  page: number
  page_size: number
}
export interface CanvasDetail extends CanvasSummary {
  schema_version: number
  graph: CanvasGraph
  graph_hash: string
  bindings: CanvasBinding[]
}
export interface CanvasGenerateInput {
  expected_revision: number
  client_token: string
  precheck_token: string
}
export interface CanvasReconcileResult {
  found: boolean
  job?: OpenJob
  submission_state?: CanvasBinding['submission_state']
}
export type CanvasGenerationKind = OpenJobKind
