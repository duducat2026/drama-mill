import { computed, type Ref } from 'vue'
import type { CanvasGraph } from '~/types/canvas'
import { clampZoom, fitViewport } from '~/utils/canvas-graph'
import { zoomAround, type Point } from '~/utils/canvas-geometry'

export function useCanvasViewport(graph: Ref<CanvasGraph | null>) {
  const viewport = computed({
    get: () => graph.value?.viewport || { x: 80, y: 80, zoom: 1 },
    set: value => { if (graph.value) graph.value.viewport = value },
  })

  function panBy(dx: number, dy: number) {
    viewport.value = {
      ...viewport.value,
      x: Math.max(-1_000_000, Math.min(1_000_000, viewport.value.x + dx)),
      y: Math.max(-1_000_000, Math.min(1_000_000, viewport.value.y + dy)),
    }
  }

  function zoomAt(nextZoom: number, anchor: Point) {
    viewport.value = zoomAround(viewport.value, clampZoom(nextZoom), anchor)
  }

  function zoomBy(factor: number, width: number, height: number) {
    zoomAt(viewport.value.zoom * factor, { x: width / 2, y: height / 2 })
  }

  function fit(width: number, height: number, padding = 80) {
    if (graph.value && width > 0 && height > 0) viewport.value = fitViewport(graph.value, width, height, padding)
  }

  function centerFor(width: number, height: number): Point {
    return {
      x: (width / 2 - viewport.value.x) / viewport.value.zoom,
      y: (height / 2 - viewport.value.y) / viewport.value.zoom,
    }
  }

  return { viewport, panBy, zoomAt, zoomBy, fit, centerFor }
}
