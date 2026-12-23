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

    <div v-if="graph" class="cw-stage" @dragover.prevent @drop="onDrop">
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
        :image-assets="imageAssets"
        :reversing="reversing"
        @update="graphView.updateNode"
        @param="updateParam"
        @precheck="generationView.runPrecheck"
        @submit="generationView.submit"
        @reconcile="generationView.reconcilePending"
        @reverse="reversePrompt"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, computed, reactive, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { Loader2 } from 'lucide-vue-next'
import CanvasViewport from '~/components/canvas/CanvasViewport.vue'
import { canvasAPI } from '~/api/canvas'
import { uploadAPI } from '~/api/assets'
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
const reversing = ref(false)
const hashes = ref<Record<string, string>>({})
let media: MediaQueryList | null = null

const jobFor = (nodeId: string) => {
  const binding = documentView.bindings.find(item => item.node_id === nodeId)
  return binding?.job_id ? generationView.jobs[binding.job_id] : undefined
}
const isLinked = (nodeId?: string) => !!nodeId && !!graph.value?.edges.some(edge => edge.target_node_id === nodeId)
const imageAssets = computed(() => (graph.value?.nodes || [])
  .filter(node => node.type === 'image' && typeof node.params?.source_url === 'string' && node.params.source_url)
  .map(node => ({ id: node.id, label: node.label || node.id.slice(-4), url: String(node.params!.source_url) })))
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
// 反推提示词：结果回填为新文本节点；图片节点无入边时自动接为提示词源，便于改词后重新生成
async function reversePrompt() {
  const node = graphView.selectedNode
  if (!graph.value || !node || node.type !== 'image' || !documentState.currentId.value) return
  reversing.value = true
  try {
    const { prompt } = await canvasAPI.reversePrompt(documentState.currentId.value, node.id)
    if (!graph.value) return
    const position = nextNodePosition(graph.value, 'text', { x: node.x, y: node.y })
    const created = graphState.addNode('text', position.x, position.y)
    if (created) {
      graphState.updateNode(created.id, { label: t('canvas.reverseNodeLabel'), text: prompt })
      if (!isLinked(node.id)) graphState.connect(created.id, node.id)
    }
    toast.success(t('canvas.reverseDone'))
  } catch (err) {
    toast.error(err instanceof Error && err.message ? err.message : t('canvas.reverseFailed'))
  } finally { reversing.value = false }
}
// 拖入本地图片/视频自动上传并建节点（万镜一刻式素材导入），单次最多 5 个文件
async function onDrop(event: DragEvent) {
  const files = Array.from(event.dataTransfer?.files || [])
    .filter(file => file.type.startsWith('image/') || file.type.startsWith('video/'))
  if (!files.length || !graph.value) return
  for (const file of files.slice(0, 5)) {
    const type: CanvasNodeType = file.type.startsWith('image/') ? 'image' : 'video'
    try {
      const uploaded = type === 'image' ? await uploadAPI.image(file) : await uploadAPI.video(file)
      if (!graph.value) return
      const center = viewportRef.value?.center() || { x: 160, y: 140 }
      const position = nextNodePosition(graph.value, type, center)
      const created = graphState.addNode(type, position.x, position.y)
      if (created) graphState.updateNode(created.id, { params: { ...(created.params || {}), source_url: uploaded.url } })
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : t('canvas.uploadFailed'))
    }
  }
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
  const size = viewportRef.value?.measureNow()
  if (size) viewport.fit(size.width, size.height, mobile.value ? 24 : 80)
}
function onKeydown(event: KeyboardEvent) {
  const target = event.target
  // 非 Element target（如合成事件落在 window）忽略；模态浮层打开期间背景快捷键一律失效
  if (!(target instanceof Element)) return
  if (target.closest('[aria-modal="true"]')) return
  if (target.matches('input, textarea, select, [contenteditable="true"]')) return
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
  // 同步重测容器：ResizeObserver 回调可能尚未更新 size，直接取会拿到桌面旧尺寸导致窄屏溢出
  const size = viewportRef.value?.measureNow()
  if (size) viewport.fit(size.width, size.height, 24)
  // 自动 fit 不落地：避免窄屏缩放被自动保存后污染桌面端视口
  documentState.syncViewOnlySnapshot()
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
