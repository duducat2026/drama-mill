import type { PlaygroundRequest } from '~/api/playground'
import type { OpenJobRequest } from '~/api/openApi'
import type { CanvasGraph, CanvasNode } from '~/types/canvas'
import { effectivePrompt, normalizedNodeParams } from './canvas-graph'

export function canvasPlaygroundRequest(
  graph: CanvasGraph,
  node: CanvasNode,
  canvasId = '',
  revision = 0,
): PlaygroundRequest | null {
  if (node.type === 'text') return null
  const params = normalizedNodeParams(node) as Omit<OpenJobRequest, 'prompt' | 'kind'>
  return {
    kind: node.type,
    prompt: effectivePrompt(graph, node),
    ...(node.model ? { model: node.model } : {}),
    ...params,
    ...(canvasId ? { user_data: { canvas_id: canvasId, node_id: node.id, version: revision } } : {}),
  }
}

export async function sha256Text(value: string): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const bytes = new TextEncoder().encode(value)
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(digest)).map(item => item.toString(16).padStart(2, '0')).join('')
  }
  return value
}
