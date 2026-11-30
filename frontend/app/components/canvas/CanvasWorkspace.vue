<template>
  <div class="canvas-workspace">
    <CanvasSwitcher
      :canvases="documentView.canvases"
      :current-id="documentView.currentId"
      :title="documentView.title"
      :save-label="documentView.saveLabel"
      :dirty="documentView.dirty"
      :conflict="documentView.conflict"
      :loading="documentView.loading"
      :error="documentView.error"
      @open="documentView.open"
      @create="documentView.create()"
      @rename="documentView.rename"
      @remove="documentView.remove"
      @reload="documentView.reload"
    />
    <CanvasToolbar
      :zoom="graph?.viewport.zoom || 1"
      :node-count="graph?.nodes.length || 0"
      :edge-count="graph?.edges.length || 0"
      @add="addNode"
      @fit="fitView"
      @zoom-in="viewportRef?.zoomBy(1.15)"
      @zoom-out="viewportRef?.zoomBy(1 / 1.15)"
    />

    <div v-if="graph" class="cw-stage">
      <CanvasViewport
        ref="viewportRef"
        :graph="graph"
        :mobile="mobile"
        :connection-source="connectionSource"
        @update-viewport="graphView.updateViewport"
        @clear-selection="graphView.clearSelection"
        @connection-move="connectionPointer = $event"
        @connection-cancel="cancelConnection"
      >
        <template #edges>
          <CanvasEdgeLayer :graph="graph" :connection-source="connectionSource" :pointer="connectionPointer" @remove-edge="graphView.removeEdge" />
        </template>
        <CanvasNode
          v-for="node in graph.nodes"
          :key="node.id"
          :node="node"
          :selected="graphView.selectedNodeId === node.id"
          :mobile="mobile"
          :zoom="graph.viewport.zoom"
          :job="jobFor(node.id)"
          :stale="staleFor(node.id)"
          :connected="isLinked(node.id)"
          @select="graphView.select"
          @update="graphView.updateNode"
          @move="graphView.moveNode"
          @delete="graphView.removeNode"
          @connect-start="startConnection"
          @connect-finish="finishConnection"
        />
      </CanvasViewport>

      <CanvasEmptyState v-if="!graph.nodes.length" @add="addNode" />
      <div v-if="documentView.loading" class="cw-loading"><Loader2 :size="22" class="cw-spin" />{{ t('canvas.loading') }}</div>

      <CanvasInspector
        :node="graphView.selectedNode"
        :model-options="generationView.modelOptions"
        :linked="isLinked(graphView.selectedNode?.id)"
        :precheck="generationView.precheck"
        :precheck-expired="generationView.precheckExpired"
        :prechecking="generationView.prechecking"
        :submitting="generationView.submitting"
        :reconciling="generationView.reconciling"
        :error="generationView.error"
        :job="generationView.job"
        :binding="generationView.binding"
        :pending="!!generationView.pendingSubmission"
        :output-stale="generationView.outputStale"
        @update="graphView.updateNode"
        @param="updateParam"
        @precheck="generationView.runPrecheck"
        @submit="generationView.submit"
        @reconcile="generationView.reconcilePending"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Loader2 } from 'lucide-vue-next'
import CanvasViewport from '~/components/canvas/CanvasViewport.vue'
import { useCanvasDocument } from '~/composables/useCanvasDocument'
import { useCanvasGraph } from '~/composables/useCanvasGraph'
import { useCanvasViewport } from '~/composables/useCanvasViewport'
import { useNodeGeneration } from '~/composables/useNodeGeneration'
import { nextNodePosition, nodeInputSignature } from '~/utils/canvas-graph'
import { sha256Text } from '~/utils/canvas-request'
import type { CanvasNodeType } from '~/types/canvas'
import type { Point } from '~/utils/canvas-geometry'

const { t } = useI18n()
const documentState = useCanvasDocument()
const graphState = useCanvasGraph(documentState.graph)
const viewport = useCanvasViewport(documentState.graph)
const generation = useNodeGeneration({
  canvasId: documentState.currentId,
  graph: documentState.graph,
  node: graphState.selectedNode,
  bindings: documentState.bindings,
  saveNow: documentState.saveNow,
})
const graph = documentState.graph
const documentView = reactive(documentState)
const graphView = reactive(graphState)
const generationView = reactive(generation)
const viewportRef = ref<InstanceType<typeof CanvasViewport>>()
const mobile = ref(false)
const connectionSource = ref('')
const connectionPointer = ref<Point | null>(null)
const hashes = ref<Record<string, string>>({})
let media: MediaQueryList | null = null

const jobFor = (nodeId: string) => {
  const binding = documentView.bindings.find(item => item.node_id === nodeId)
  return binding?.job_id ? generationView.jobs[binding.job_id] : undefined
}
const isLinked = (nodeId?: string) => !!nodeId && !!graph.value?.edges.some(edge => edge.target_node_id === nodeId)
const staleFor = (nodeId: string) => {
  const binding = documentView.bindings.find(item => item.node_id === nodeId)
  return !!binding?.job_id && !!hashes.value[nodeId] && binding.input_hash !== hashes.value[nodeId]
}

async function refreshHashes() {
  if (!graph.value) return
  const entries = await Promise.all(graph.value.nodes.filter(node => node.type !== 'text').map(async node => [
    node.id, await sha256Text(nodeInputSignature(graph.value!, node)),
  ] as const))
  hashes.value = Object.fromEntries(entries)
}

function addNode(type: CanvasNodeType) {
  if (!graph.value) return
  const center = viewportRef.value?.center() || { x: 160, y: 140 }
  const position = nextNodePosition(graph.value, type, center)
  graphState.addNode(type, position.x, position.y)
}
function updateParam(nodeId: string, key: string, value: unknown) {
  const node = graph.value?.nodes.find(item => item.id === nodeId)
  if (node) graphState.updateNode(nodeId, { params: { ...(node.params || {}), [key]: value } })
}
function startConnection(nodeId: string) {
  if (mobile.value) return
  connectionSource.value = nodeId
  connectionPointer.value = null
}
function finishConnection(nodeId: string) {
  if (mobile.value || !connectionSource.value) return
  const edge = graphState.connect(connectionSource.value, nodeId)
  if (!edge) toast.error(t('canvas.connectHint'))
  cancelConnection()
}
function cancelConnection() { connectionSource.value = ''; connectionPointer.value = null }
function fitView() {
  const size = viewportRef.value?.size
  if (size) viewport.fit(size.width, size.height)
}
function onKeydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null
  if (target?.matches('input, textarea, select, [contenteditable="true"]')) return
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
    event.preventDefault()
    void documentState.saveNow()
  } else if (event.key === 'Delete' || event.key === 'Backspace') {
    if (graphState.selectedNodeId.value) graphState.removeNode(graphState.selectedNodeId.value)
  } else if (event.key === 'Escape') {
    cancelConnection()
    graphState.clearSelection()
  }
}
function onMedia(event: MediaQueryListEvent) { mobile.value = event.matches }

watch(graph, () => { void refreshHashes() }, { deep: true, immediate: true })
watch(documentState.currentId, () => { graphState.clearSelection(); cancelConnection() })
watch([mobile, documentState.currentId], async ([isMobile, id]) => {
  if (!isMobile || !id || !graph.value) return
  await nextTick()
  const size = viewportRef.value?.size
  if (size) viewport.fit(size.width, size.height)
}, { flush: 'post' })
onMounted(() => {
  media = window.matchMedia('(max-width: 820px)')
  mobile.value = media.matches
  media.addEventListener('change', onMedia)
  window.addEventListener('keydown', onKeydown)
  void documentState.initialize()
})
onBeforeUnmount(() => {
  media?.removeEventListener('change', onMedia)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<style scoped src="~/assets/styles/canvas-workspace.css"></style>
