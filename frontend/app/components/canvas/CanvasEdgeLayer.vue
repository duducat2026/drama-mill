<template>
  <svg class="canvas-edges" aria-hidden="true">
    <defs>
      <marker id="canvas-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--cv-signal)" />
      </marker>
    </defs>
    <g v-for="edge in edges" :key="edge.id" class="ce-edge" @pointerdown.stop.prevent="$emit('remove-edge', edge.id)">
      <path :d="edge.path" class="ce-hit" />
      <path :d="edge.path" class="ce-line" marker-end="url(#canvas-arrow)" />
      <circle :cx="edge.mid.x" :cy="edge.mid.y" r="4" class="ce-dot" />
    </g>
    <path v-if="previewPath" :d="previewPath" class="ce-preview" marker-end="url(#canvas-arrow)" />
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { CanvasGraph } from '~/types/canvas'
import { bezierPath, edgeMidpoint, sourcePort, targetPort, type Point } from '~/utils/canvas-geometry'

const props = defineProps<{
  graph: CanvasGraph
  connectionSource: string
  pointer: Point | null
}>()
defineEmits<{ 'remove-edge': [id: string] }>()

const edges = computed(() => props.graph.edges.flatMap(edge => {
  const source = props.graph.nodes.find(node => node.id === edge.source_node_id)
  const target = props.graph.nodes.find(node => node.id === edge.target_node_id)
  if (!source || !target) return []
  const from = sourcePort(source)
  const to = targetPort(target)
  return [{ ...edge, path: bezierPath(from, to), mid: edgeMidpoint(from, to) }]
}))
const previewPath = computed(() => {
  if (!props.connectionSource || !props.pointer) return ''
  const source = props.graph.nodes.find(node => node.id === props.connectionSource)
  return source ? bezierPath(sourcePort(source), props.pointer) : ''
})
</script>

<style scoped src="~/assets/styles/canvas-edges.css"></style>
