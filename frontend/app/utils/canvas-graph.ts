import type { CanvasEdge, CanvasGraph, CanvasNode, CanvasNodeType, CanvasViewport } from '~/types/canvas'
import type { Point } from '~/utils/canvas-geometry'

export function emptyCanvasGraph(): CanvasGraph {
  return { schema_version: 1, nodes: [], edges: [], viewport: { x: 80, y: 80, zoom: 1 } }
}

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object') {
    const item = value as Record<string, unknown>
    return `{${Object.keys(item).sort().map(key => `${JSON.stringify(key)}:${stableStringify(item[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export function effectivePrompt(graph: CanvasGraph, node: CanvasNode): string {
  const edge = graph.edges.find(item => item.target_node_id === node.id)
  const source = edge ? graph.nodes.find(item => item.id === edge.source_node_id) : null
  return (source?.text || node.prompt || '').trim()
}

export function normalizedNodeParams(node: CanvasNode): Record<string, unknown> {
  const params = node.params || {}
  if (node.type === 'image') {
    return {
      size: typeof params.size === 'string' && params.size ? params.size : '1920x1080',
      reference_images: Array.isArray(params.reference_images) ? params.reference_images : [],
    }
  }
  return {
    duration: typeof params.duration === 'number' ? params.duration : 5,
    aspect_ratio: typeof params.aspect_ratio === 'string' && params.aspect_ratio ? params.aspect_ratio : '16:9',
    resolution: typeof params.resolution === 'string' && params.resolution ? params.resolution : '720p',
    generate_audio: params.generate_audio !== false,
    reference_image_urls: Array.isArray(params.reference_image_urls) ? params.reference_image_urls : [],
    reference_video_urls: Array.isArray(params.reference_video_urls) ? params.reference_video_urls : [],
    reference_audio_urls: Array.isArray(params.reference_audio_urls) ? params.reference_audio_urls : [],
    ...(typeof params.image_url === 'string' && params.image_url ? { image_url: params.image_url } : {}),
    ...(typeof params.first_frame_url === 'string' && params.first_frame_url ? { first_frame_url: params.first_frame_url } : {}),
    ...(typeof params.last_frame_url === 'string' && params.last_frame_url ? { last_frame_url: params.last_frame_url } : {}),
  }
}

export function nodeInputSignature(graph: CanvasGraph, node: CanvasNode): string {
  if (node.type === 'text') return node.text || ''
  return stableStringify({
    prompt: effectivePrompt(graph, node), model: node.model || null, params: normalizedNodeParams(node),
  })
}

export function canvasNodeSize(type: CanvasNodeType) {
  if (type === 'text') return { width: 300, height: 220 }
  if (type === 'image') return { width: 320, height: 300 }
  return { width: 340, height: 300 }
}

let sequence = 0
export function createCanvasNode(type: CanvasNodeType, x: number, y: number): CanvasNode {
  const id = `node-${Date.now().toString(36)}-${(++sequence).toString(36)}`
  const base = { id, type, label: type === 'text' ? '文本' : type === 'image' ? '图片' : '视频', x, y }
  const size = canvasNodeSize(type)
  if (type === 'text') return { ...base, ...size, text: '' }
  if (type === 'image') return {
    ...base, ...size, prompt: '', model: '',
    params: { size: '1920x1080', reference_images: [] },
  }
  return {
    ...base, ...size, prompt: '', model: '',
    params: {
      duration: 5, aspect_ratio: '16:9', resolution: '720p', generate_audio: true,
      reference_image_urls: [], reference_video_urls: [], reference_audio_urls: [],
    },
  }
}

export function nextNodePosition(graph: CanvasGraph, type: CanvasNodeType, center: Point): Point {
  const size = canvasNodeSize(type)
  const gap = 56
  const clamp = (value: number) => Math.max(-1_000_000, Math.min(1_000_000, value))
  const free = (x: number, y: number) => graph.nodes.every(node =>
    x + size.width + gap <= node.x || node.x + node.width + gap <= x ||
    y + size.height + gap <= node.y || node.y + node.height + gap <= y,
  )
  for (let radius = 0; radius <= 25; radius++) {
    const offsets: Array<[number, number]> = radius === 0 ? [[0, 0]] : [
      [0, radius], [radius, 0], [0, -radius], [-radius, 0],
      ...Array.from({ length: (radius * 2 + 1) ** 2 }, (_, index) => {
        const row = -radius + Math.floor(index / (radius * 2 + 1))
        const column = -radius + (index % (radius * 2 + 1))
        return [row, column] as [number, number]
      }).filter(([row, column]) => Math.max(Math.abs(row), Math.abs(column)) === radius &&
        !(row === 0 || column === 0)),
    ]
    for (const [row, column] of offsets) {
      const x = clamp(center.x - size.width / 2 + column * 400)
      const y = clamp(center.y - size.height / 2 + row * 340)
      if (free(x, y)) return { x, y }
    }
  }
  const index = graph.nodes.length
  return {
    x: clamp(center.x - size.width / 2 + (index % 3) * 400),
    y: clamp(center.y - size.height / 2 + Math.floor(index / 3) * 340),
  }
}

export function connectNodes(graph: CanvasGraph, sourceId: string, targetId: string): CanvasEdge | null {
  const source = graph.nodes.find(node => node.id === sourceId)
  const target = graph.nodes.find(node => node.id === targetId)
  if (!source || !target || source.type !== 'text' || target.type === 'text' || sourceId === targetId) return null
  if (graph.edges.some(edge => edge.target_node_id === targetId)) return null
  const edge: CanvasEdge = {
    id: `edge-${Date.now().toString(36)}-${(++sequence).toString(36)}`,
    source_node_id: sourceId, source_port: 'text', target_node_id: targetId, target_port: 'prompt',
  }
  graph.edges.push(edge)
  return edge
}

export function cloneGraph(graph: CanvasGraph): CanvasGraph {
  return JSON.parse(JSON.stringify(graph)) as CanvasGraph
}

export function clampZoom(zoom: number): number {
  return Math.max(0.1, Math.min(2.5, zoom))
}

export function viewportBounds(graph: CanvasGraph) {
  if (!graph.nodes.length) return { x: 0, y: 0, width: 1, height: 1 }
  const minX = Math.min(...graph.nodes.map(node => node.x))
  const minY = Math.min(...graph.nodes.map(node => node.y))
  const maxX = Math.max(...graph.nodes.map(node => node.x + node.width))
  const maxY = Math.max(...graph.nodes.map(node => node.y + node.height))
  return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) }
}

export function fitViewport(graph: CanvasGraph, width: number, height: number, padding = 80): CanvasViewport {
  const bounds = viewportBounds(graph)
  const zoom = clampZoom(Math.min((width - padding * 2) / bounds.width, (height - padding * 2) / bounds.height, 1.5))
  return {
    zoom,
    x: (width - bounds.width * zoom) / 2 - bounds.x * zoom,
    y: (height - bounds.height * zoom) / 2 - bounds.y * zoom,
  }
}
