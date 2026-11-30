import type { CanvasNode, CanvasViewport } from '~/types/canvas'

export interface Point { x: number; y: number }

export function screenToWorld(clientX: number, clientY: number, rect: DOMRect, viewport: CanvasViewport): Point {
  return { x: (clientX - rect.left - viewport.x) / viewport.zoom, y: (clientY - rect.top - viewport.y) / viewport.zoom }
}

export function zoomAround(viewport: CanvasViewport, nextZoom: number, anchor: Point): CanvasViewport {
  const zoom = Math.max(0.1, Math.min(2.5, nextZoom))
  return {
    zoom,
    x: anchor.x - (anchor.x - viewport.x) * (zoom / viewport.zoom),
    y: anchor.y - (anchor.y - viewport.y) * (zoom / viewport.zoom),
  }
}

export function sourcePort(node: CanvasNode): Point {
  return { x: node.x + node.width, y: node.y + node.height / 2 }
}

export function targetPort(node: CanvasNode): Point {
  return { x: node.x, y: node.y + node.height / 2 }
}

export function bezierPath(from: Point, to: Point): string {
  const bend = Math.max(60, Math.abs(to.x - from.x) * 0.45)
  return `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`
}

export function edgeMidpoint(from: Point, to: Point): Point {
  return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
}
