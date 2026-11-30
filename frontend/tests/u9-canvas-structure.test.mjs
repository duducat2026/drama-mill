import { readFileSync, readdirSync, statSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')
const files = dir => readdirSync(new URL(dir, root)).map(name => `${dir}/${name}`)

const api = read('app/api/canvas.ts')
const types = read('app/types/canvas.ts')
const graph = read('app/utils/canvas-graph.ts')
const geometry = read('app/utils/canvas-geometry.ts')
const request = read('app/utils/canvas-request.ts')
const documentState = read('app/composables/useCanvasDocument.ts')
const graphState = read('app/composables/useCanvasGraph.ts')
const viewport = read('app/composables/useCanvasViewport.ts')
const polling = read('app/composables/useCanvasJobPolling.ts')
const generation = read('app/composables/useNodeGeneration.ts')
const workspace = read('app/components/canvas/CanvasWorkspace.vue')
const node = read('app/components/canvas/CanvasNode.vue')
const viewportComponent = read('app/components/canvas/CanvasViewport.vue')
const edges = read('app/components/canvas/CanvasEdgeLayer.vue')
const inspector = read('app/components/canvas/CanvasInspector.vue')
const output = read('app/components/canvas/CanvasNodeOutput.vue')
const fields = read('app/components/open-api/GenerationParameterFields.vue')
const modelSelect = read('app/components/ModelSelect.vue')

test('画布 API 与类型覆盖 CRUD、revision、生成和 reconcile 契约', () => {
  assert.match(api, /const base = '\/canvas\/canvases'/)
  assert.match(api, /list: \(limit = 50\)/)
  assert.match(api, /create: \(title: string, graph\?: CanvasGraph\)/)
  assert.match(api, /expected_revision: expectedRevision/)
  assert.match(api, /api\.patch<CanvasDetail>/)
  assert.match(api, /expected_revision=\$\{expectedRevision\}/)
  assert.match(api, /\/generate`/)
  assert.match(api, /\/reconcile`/)
  assert.match(types, /from '~\/api\/openApi'/)
  assert.match(types, /export type CanvasNodeType = 'text' \| 'image' \| 'video'/)
  assert.match(types, /submission_state: 'pending' \| 'submitted' \| 'failed'/)
})

test('模型选择器保留不在当前配置中的历史模型名', () => {
  assert.match(modelSelect, /picked\.value\?\.model \|\| props\.modelValue \|\| props\.defaultLabel/)
})

test('画布图操作限制文本到生成节点连线，并解析有效提示词', () => {
  assert.match(graph, /source\.type !== 'text' \|\| target\.type === 'text'/)
  assert.match(graph, /target_node_id === targetId/)
  assert.match(graph, /source\?\.text \|\| node\.prompt/)
  assert.match(graph, /reference_images: Array\.isArray/)
  assert.match(graph, /reference_image_urls: Array\.isArray/)
  assert.match(graph, /clampZoom/)
  assert.match(graph, /fitViewport/)
})

test('新增节点按碰撞避让布局，Nuxt locale 关键文案保持内联', () => {
  assert.match(graph, /export function nextNodePosition/)
  assert.match(graph, /const gap = 56/)
  assert.match(workspace, /nextNodePosition\(graph\.value, type, center\)/)
  for (const locale of ['zh', 'en']) {
    const source = read(`app/i18n/locales/${locale}.ts`)
    assert.match(source, /canvas: \{/)
    assert.match(source, /openApi: \{/)
    assert.doesNotMatch(source, /import .*Canvas|\.\.\.canvas|\.\.\.openApi/)
  }
})

test('视口几何支持世界坐标换算、鼠标锚点缩放和适配视图', () => {
  assert.match(geometry, /export function screenToWorld/)
  assert.match(geometry, /export function zoomAround/)
  assert.match(geometry, /export function bezierPath/)
  assert.match(geometry, /export function sourcePort/)
  assert.match(geometry, /export function targetPort/)
  assert.match(viewport, /function fit\(width: number, height: number\)/)
  assert.match(viewport, /zoomAround\(/)
})

test('自动保存使用 800ms debounce、单飞队列与 revision 冲突保护', () => {
  assert.match(documentState, /function scheduleSave\(delay = 800\)/)
  assert.match(documentState, /if \(inFlight\)/)
  assert.match(documentState, /queued = true/)
  assert.match(documentState, /expectedRevision = revision\.value/)
  assert.match(documentState, /err instanceof ApiError && err\.status === 409/)
  assert.match(documentState, /if \(dirty\.value && !conflict\.value\) scheduleSave\(0\)/)
  assert.match(documentState, /applyDetail\(detail, unchangedLocally\)/)
})

test('刷新后恢复会话内当前画布，且只持久化画布 ID', () => {
  assert.match(documentState, /sessionStorage\.getItem\(storageKey\)/)
  assert.match(documentState, /sessionStorage\.setItem\(storageKey, id\)/)
  assert.match(documentState, /canvases\.value\.find\(item => item\.id === requested\) \|\| canvases\.value\[0\]/)
  assert.doesNotMatch(documentState, /sessionStorage\.setItem\([^\n]*(graph|prompt|text)/)
})

test('生成前强制保存，稳定 token 对账并回写本地 binding', () => {
  assert.match(generation, /async function ensureSaved\(\)/)
  assert.match(generation, /const saved = await ensureSaved\(\)/)
  assert.match(generation, /saved\.revision !== precheckRevision\.value/)
  assert.match(generation, /saveBeforeGenerate/)
  assert.match(generation, /pending\.value\[nodeKey\.value\] = \{ token, hash: submissionHash \}/)
  assert.match(generation, /upsertBinding\(nodeId, token, next\.job_id, submissionHash\)/)
  assert.match(generation, /upsertBinding\(node\.value\.id, current\.token, result\.job\.job_id, current\.hash\)/)
  assert.match(generation, /pending\.value\[key\] = \{ token: item\.client_token, hash: item\.input_hash \}/)
  assert.match(generation, /if \(!\(err instanceof ApiError\) \|\| err\.status >= 500\) await reconcilePending\(\)/)
  assert.doesNotMatch(generation, /catch[\s\S]*?clientToken\.value = ''[\s\S]*?throw err/)
})

test('预检与生成使用相同画布元数据，revision 变化要求重新预检', () => {
  assert.match(generation, /canvasPlaygroundRequest\(saved\.graph, savedNode, saved\.id, saved\.revision\)/)
  assert.match(request, /user_data: \{ canvas_id: canvasId, node_id: node\.id, version: revision \}/)
  assert.match(generation, /precheckRevision\.value = saved\.revision/)
})

test('轮询复用可见性暂停原语，仅追踪活动作业', () => {
  assert.match(polling, /useOverseasTaskPolling/)
  assert.match(polling, /\['queued', 'running'\]/)
  assert.match(polling, /function sync\(\)/)
  assert.match(polling, /return \{ poll, sync \}/)
  const primitive = read('app/composables/episode/useOverseasTaskPolling.ts')
  assert.match(primitive, /document\.hidden/)
  assert.match(primitive, /visibilitychange/)
  assert.match(primitive, /onBeforeUnmount\(stop\)/)
})

test('工作台组合文档、图、视口和生成状态，快捷键与移动端模式齐全', () => {
  assert.match(workspace, /reactive\(documentState\)/)
  assert.match(workspace, /reactive\(graphState\)/)
  assert.match(workspace, /reactive\(generation\)/)
  assert.match(workspace, /documentView\.bindings\.find/)
  assert.doesNotMatch(workspace, /documentState\.bindings\.find/)
  assert.match(workspace, /matchMedia\('\(max-width: 820px\)'\)/)
  assert.match(workspace, /event\.key\.toLowerCase\(\) === 's'/)
  assert.match(workspace, /event\.key === 'Delete'/)
  assert.match(workspace, /event\.key === 'Escape'/)
  assert.match(workspace, /@update-viewport="graphView\.updateViewport"/)
  assert.match(workspace, /@connect-start="startConnection"/)
  assert.match(workspace, /@connect-finish="finishConnection"/)
  assert.doesNotMatch(workspace, /^    <CanvasInspector/m)
  assert.match(workspace, /viewport\.fit\(size\.width, size\.height\)/)
})

test('三类节点、SVG 连线、拖拽和移动端禁用端口已实现', () => {
  assert.match(node, /node\.type === 'text'/)
  assert.match(node, /node\.type === 'image'/)
  assert.match(node, /@pointermove="onMove"/)
  assert.match(node, /@pointerup="finishDrag"/)
  assert.match(node, /v-if="!mobile && node\.type === 'text'"/)
  assert.match(node, /v-else-if="!mobile"/)
  assert.match(node, /if \(props\.mobile \|\| event\.button !== 0\) return/)
  assert.match(viewportComponent, /if \(event\.button !== 0\) return/)
  assert.doesNotMatch(viewportComponent, /event\.button !== 0 \|\| props\.mobile/)
  assert.match(edges, /<svg class="canvas-edges"/)
  assert.match(edges, /marker-end="url\(#canvas-arrow\)"/)
  assert.match(edges, /@pointerdown\.stop\.prevent="\$emit\('remove-edge', edge\.id\)"/)
})

test('检查器复用共享参数字段并保留费用确认与对账入口', () => {
  assert.match(inspector, /<OpenApiGenerationParameterFields/)
  assert.match(inspector, /@update:param=/)
  assert.match(inspector, /precheck\.estimate\.amount/)
  assert.match(inspector, /:disabled="!precheck \|\| precheckExpired/)
  assert.match(inspector, /@click="\$emit\('reconcile'\)"/)
  assert.match(fields, /reference_images/)
  assert.match(fields, /first_frame_url/)
  assert.match(fields, /reference_video_urls/)
  assert.match(fields, /generate_audio/)
})

test('产物通过 JWT Blob 读取并处理竞态，移动端不直接暴露公开 URL', () => {
  assert.match(output, /fetchPlaygroundOutput\(output\.value\.content_url\)/)
  assert.match(output, /URL\.createObjectURL\(blob\)/)
  assert.match(output, /URL\.revokeObjectURL/)
  assert.match(output, /if \(current !== sequence\) return/)
  assert.doesNotMatch(output, /:src="output\.content_url"|localStorage/)
})

test('画布请求与图形正文不落 localStorage，日志抑制覆盖画布路径', () => {
  const canvasFiles = [
    ...files('app/components/canvas'), ...files('app/composables').filter(name => /useCanvas|useNodeGeneration/.test(name)),
    ...files('app/utils').filter(name => /canvas-/.test(name)), 'app/api/canvas.ts', 'app/types/canvas.ts',
  ]
  for (const path of canvasFiles) assert.doesNotMatch(read(path), /localStorage\.(setItem|getItem)/, path)
  assert.match(request, /canvasPlaygroundRequest/)
  assert.match(request, /sha256Text/)
  assert.match(read('app/api/core.ts'), /path\.startsWith\('\/canvas'\)/)
})

test('新增画布文件全部不超过 300 行且样式引用完整', () => {
  const paths = [
    ...files('app/components/canvas'), ...files('app/composables').filter(name => /useCanvas|useNodeGeneration/.test(name)),
    ...files('app/utils').filter(name => /canvas-/.test(name)), ...files('app/assets/styles').filter(name => /canvas-|generation-fields/.test(name)),
    'app/api/canvas.ts', 'app/types/canvas.ts', 'app/pages/canvas.vue',
    'app/components/open-api/GenerationParameterFields.vue', 'app/i18n/locales/zh-canvas.ts', 'app/i18n/locales/en-canvas.ts',
  ]
  for (const path of paths) {
    assert.ok(statSync(new URL(path, root)).size > 0, path)
    assert.ok(read(path).split('\n').length <= 300, `${path} exceeds 300 lines`)
  }
  for (const path of files('app/components/canvas')) {
    for (const match of read(path).matchAll(/src="~\/assets\/styles\/([^"]+)"/g)) {
      assert.ok(statSync(new URL(`app/assets/styles/${match[1]}`, root)).size > 0, match[1])
    }
  }
})
