/*
 * Drama Mill — AI 短剧生成平台
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */
import { createHash } from 'node:crypto'
import { CanvasError, invalidCanvas } from './canvas-errors.js'

export const CANVAS_SCHEMA_VERSION = 1
export const CANVAS_MAX_NODES = 200
export const CANVAS_MAX_EDGES = 300
export const CANVAS_MAX_GRAPH_BYTES = 512 * 1024

export interface CanvasViewport { x: number; y: number; zoom: number }
export interface CanvasNode {
  id: string
  type: 'text' | 'image' | 'video'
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
  source_port: 'text'
  target_node_id: string
  target_port: 'prompt'
}
export interface CanvasGraph {
  schema_version: 1
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  viewport: CanvasViewport
}

export function emptyCanvasGraph(): CanvasGraph {
  return { schema_version: 1, nodes: [], edges: [], viewport: { x: 80, y: 80, zoom: 1 } }
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalidCanvas('画布结构无效')
  return value as Record<string, unknown>
}

function safeId(value: unknown, field: string): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(value)) invalidCanvas(`${field} 无效`)
  return value
}

function finite(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) invalidCanvas(`${field} 无效`)
  return value
}

function shortText(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || value.length > max) invalidCanvas(`${field} 无效`)
  return value
}

function parseNode(raw: unknown): CanvasNode {
  const item = object(raw)
  const type = item.type
  if (!['text', 'image', 'video'].includes(String(type))) invalidCanvas('节点类型无效')
  const node: CanvasNode = {
    id: safeId(item.id, '节点 id'),
    type: type as CanvasNode['type'],
    label: shortText(item.label ?? '', '节点名称', 80),
    x: finite(item.x, '节点 x', -1_000_000, 1_000_000),
    y: finite(item.y, '节点 y', -1_000_000, 1_000_000),
    width: finite(item.width ?? 280, '节点宽度', 180, 800),
    height: finite(item.height ?? 180, '节点高度', 100, 800),
  }
  if (type === 'text') node.text = shortText(item.text ?? '', '文本内容', 8000)
  else {
    node.prompt = shortText(item.prompt ?? '', '提示词', 8000)
    node.model = shortText(item.model ?? '', '模型', 256)
    node.params = object(item.params ?? {})
  }
  return node
}

function parseEdges(raw: unknown, nodes: CanvasNode[]): CanvasEdge[] {
  if (!Array.isArray(raw) || raw.length > CANVAS_MAX_EDGES) invalidCanvas('连线数量无效')
  const byId = new Map(nodes.map(node => [node.id, node]))
  const seen = new Set<string>()
  const targets = new Set<string>()
  return raw.map((value) => {
    const item = object(value)
    const edge: CanvasEdge = {
      id: safeId(item.id, '连线 id'),
      source_node_id: safeId(item.source_node_id, '来源节点'),
      source_port: 'text',
      target_node_id: safeId(item.target_node_id, '目标节点'),
      target_port: 'prompt',
    }
    if (item.source_port !== 'text' || item.target_port !== 'prompt') invalidCanvas('连线端口无效')
    const source = byId.get(edge.source_node_id)
    const target = byId.get(edge.target_node_id)
    if (!source || !target || source.type !== 'text' || !['image', 'video'].includes(target.type)) invalidCanvas('连线类型无效')
    if (source.id === target.id || seen.has(edge.id) || targets.has(target.id)) invalidCanvas('连线重复或形成环路')
    seen.add(edge.id)
    targets.add(target.id)
    return edge
  })
}

export function validateCanvasGraph(raw: unknown): CanvasGraph {
  const item = object(raw)
  if (item.schema_version !== CANVAS_SCHEMA_VERSION) throw new CanvasError(422, 'CANVAS_SCHEMA_UNSUPPORTED', '画布版本不支持')
  if (!Array.isArray(item.nodes) || item.nodes.length > CANVAS_MAX_NODES) invalidCanvas('节点数量无效')
  const nodes = item.nodes.map(parseNode)
  if (new Set(nodes.map(node => node.id)).size !== nodes.length) invalidCanvas('节点 id 重复')
  const viewport = object(item.viewport)
  const graph: CanvasGraph = {
    schema_version: 1,
    nodes,
    edges: parseEdges(item.edges, nodes),
    viewport: {
      x: finite(viewport.x, '视口 x', -1_000_000, 1_000_000),
      y: finite(viewport.y, '视口 y', -1_000_000, 1_000_000),
      zoom: finite(viewport.zoom, '视口缩放', 0.1, 2.5),
    },
  }
  if (Buffer.byteLength(JSON.stringify(graph)) > CANVAS_MAX_GRAPH_BYTES) invalidCanvas('画布内容超过 512KB')
  return graph
}

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object') {
    const item = value as Record<string, unknown>
    return `{${Object.keys(item).sort().map(key => `${JSON.stringify(key)}:${stableStringify(item[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export function canvasGraphHash(graph: CanvasGraph): string {
  return createHash('sha256').update(stableStringify(graph)).digest('hex')
}

export function effectiveNodePrompt(graph: CanvasGraph, node: CanvasNode): string {
  const edge = graph.edges.find(item => item.target_node_id === node.id)
  const source = edge ? graph.nodes.find(item => item.id === edge.source_node_id) : null
  return (source?.text || node.prompt || '').trim()
}
