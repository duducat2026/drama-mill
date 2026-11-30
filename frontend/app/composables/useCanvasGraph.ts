import { computed, ref, type Ref } from 'vue'
import type { CanvasGraph, CanvasNode, CanvasNodeType, CanvasViewport } from '~/types/canvas'
import { connectNodes, createCanvasNode } from '~/utils/canvas-graph'

export function useCanvasGraph(graph: Ref<CanvasGraph | null>) {
  const selectedNodeId = ref('')
  const selectedNode = computed(() => graph.value?.nodes.find(node => node.id === selectedNodeId.value))

  function select(id: string) {
    selectedNodeId.value = id
  }

  function addNode(type: CanvasNodeType, x = 120, y = 120) {
    if (!graph.value) return null
    const node = createCanvasNode(type, x, y)
    graph.value.nodes.push(node)
    select(node.id)
    return node
  }

  function updateNode(id: string, patch: Partial<CanvasNode>) {
    const node = graph.value?.nodes.find(item => item.id === id)
    if (!node) return
    Object.assign(node, patch)
  }

  function moveNode(id: string, x: number, y: number) {
    updateNode(id, {
      x: Math.max(-1_000_000, Math.min(1_000_000, x)),
      y: Math.max(-1_000_000, Math.min(1_000_000, y)),
    })
  }

  function removeNode(id: string) {
    if (!graph.value) return
    graph.value.nodes = graph.value.nodes.filter(node => node.id !== id)
    graph.value.edges = graph.value.edges.filter(edge => edge.source_node_id !== id && edge.target_node_id !== id)
    if (selectedNodeId.value === id) selectedNodeId.value = ''
  }

  function connect(sourceId: string, targetId: string) {
    if (!graph.value) return null
    return connectNodes(graph.value, sourceId, targetId)
  }

  function removeEdge(id: string) {
    if (graph.value) graph.value.edges = graph.value.edges.filter(edge => edge.id !== id)
  }

  function updateViewport(viewport: CanvasViewport) {
    if (graph.value) graph.value.viewport = viewport
  }

  function clearSelection() {
    selectedNodeId.value = ''
  }

  return {
    selectedNodeId, selectedNode, select, clearSelection, addNode, updateNode,
    moveNode, removeNode, connect, removeEdge, updateViewport,
  }
}
