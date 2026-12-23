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
  assert.match(api, /list: \(params: \{ page\?: number; pageSize\?: number; keyword\?: string \} = \{\}\)/)
  assert.match(api, /api\.get<CanvasListResult>/)
  assert.match(types, /export interface CanvasListResult/)
  assert.match(api, /create: \(title: string, graph\?: CanvasGraph\)/)
  assert.match(api, /expected_revision: expectedRevision/)
  assert.match(api, /api\.patch<CanvasDetail>/)
  assert.match(api, /expected_revision=\$\{expectedRevision\}/)
  assert.match(api, /\/generate`/)
  assert.match(api, /\/reconcile`/)
  assert.match(api, /reversePrompt: \(id: string, nodeId: string\)/)
  assert.match(api, /\/reverse-prompt`, \{\}\)/)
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
  assert.match(viewport, /function fit\(width: number, height: number, padding = 80\)/)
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
  assert.match(workspace, /viewport\.fit\(size\.width, size\.height, mobile\.value \? 24 : 80\)/)
  // 移动端 fit 前同步重测容器，避免 ResizeObserver 未更新时拿到桌面旧尺寸
  assert.match(workspace, /viewportRef\.value\?\.measureNow\(\)/)
  assert.match(workspace, /viewport\.fit\(size\.width, size\.height, 24\)/)
  assert.match(viewportComponent, /function measureNow\(\)/)
  assert.match(viewportComponent, /defineExpose\(\{ zoomBy, center, size, measureNow \}\)/)
  // 移动端自动 fit 不落地：仅视口差异并入基线，不触发自动保存
  assert.match(documentState, /function syncViewOnlySnapshot\(\)/)
  assert.match(workspace, /documentState\.syncViewOnlySnapshot\(\)/)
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

test('画布列表管理页覆盖新建/打开/重命名/删除，URL 参数切换视图', () => {
  const manager = read('app/components/canvas/CanvasManager.vue')
  const page = read('app/pages/canvas.vue')
  assert.match(manager, /canvasAPI\.list\(\{ page: page\.value, pageSize: pageSize\.value, keyword: keyword\.value \}\)/)
  assert.match(manager, /canvases\.value = result\.items/)
  assert.match(manager, /total\.value = result\.total/)
  assert.match(manager, /setTimeout\(\(\) => \{ page\.value = 1; void refresh\(\) \}, 300\)/)
  assert.match(manager, /function goPage\(next: number\)/)
  assert.match(manager, /function setPageSize\(size: number\)/)
  assert.match(manager, /canvasAPI\.create\(t\('canvas\.defaultTitle'\)\)/)
  assert.match(manager, /@click="\$emit\('tutorial'\)"/)
  assert.match(manager, /:disabled="tutorialBusy"/)
  assert.match(manager, /v-if="item\.is_tutorial" class="cm-official-badge"/)
  assert.match(manager, /canvasAPI\.rename\(item\.id, item\.revision, name\)/)
  assert.match(manager, /canvasAPI\.remove\(item\.id, item\.revision\)/)
  assert.match(manager, /<CanvasConfirmDialog/)
  assert.match(manager, /pendingDelete\.value = item/)
  assert.match(manager, /async function confirmRemove\(\)/)
  assert.match(manager, /@confirm="confirmRemove"/)
  assert.match(manager, /@cancel="pendingDelete = null"/)
  assert.match(manager, /renamingId\.value = ''/)
  assert.match(page, /route\.query\.view !== 'editor'/)
  assert.match(page, /router\.replace\(\{ query: manage \? \{\} : \{ view: 'editor' \} \}\)/)
  assert.match(page, /<CanvasManager v-if="managing" :tutorial-busy="tutorialBusy" @open="openCanvas" @tutorial="openTutorial" \/>/)
  assert.match(page, /<CanvasWorkspace v-else \/>/)
  assert.match(page, /canvasAPI\.openTutorial\(t\('canvas\.sampleTitle'\), sampleCanvasGraph\(sampleTexts\(t\)\)\)/)
  assert.match(page, /sessionStorage\.setItem\(CANVAS_SESSION_KEY, id\)/)
  assert.match(documentState, /export const CANVAS_SESSION_KEY = 'drama_mill_canvas_id'/)
  assert.match(documentState, /const storageKey = CANVAS_SESSION_KEY/)
  assert.match(documentState, /\(await canvasAPI\.list\(\{ page: 1, pageSize: 50 \}\)\)\.items/)
  assert.match(documentState, /else await create\(\)/)
  for (const locale of ['zh', 'en']) {
    const source = read(`app/i18n/locales/${locale}.ts`)
    for (const key of [
      'manage', 'editorView', 'emptyListTitle', 'listLoadFailed', 'deleteListConfirm',
      'searchPlaceholder', 'totalCount', 'pageOf', 'sample', 'sampleTitle', 'sampleGuide', 'sampleDesc', 'openSample', 'sampleRoleText', 'sampleComboPrompt', 'sampleFusionPrompt', 'sampleFramesPrompt', 'uploadSource', 'referenceFull',
    ]) {
      assert.match(source, new RegExp(`${key}: `), `${locale}.ts missing canvas.${key}`)
    }
  }
})

test('参考图可视化管理与本地素材上传接入画布图片处理', () => {
  const refs = read('app/components/canvas/CanvasReferenceImages.vue')
  assert.match(refs, /uploadAPI\.image\(file\)/)
  assert.match(refs, /mediaUrl\(ref\)/)
  assert.match(refs, /props\.refs\.length >= props\.max/)
  assert.match(refs, /emit\('update', \[\.\.\.props\.refs, item\]\)/)
  const inspector = read('app/components/canvas/CanvasInspector.vue')
  assert.match(inspector, /<CanvasReferenceImages/)
  assert.match(inspector, /'reference_images' : 'reference_image_urls'/)
  assert.match(inspector, /uploadAPI\.image\(file\) : await uploadAPI\.video\(file\)/)
  assert.match(inspector, /emit\('param', props\.node\.id, 'source_url', uploaded\.url\)/)
  const node = read('app/components/canvas/CanvasNode.vue')
  assert.match(node, /v-else-if="sourceUrl" class="cn-source"/)
  assert.match(node, /mediaUrl\(sourceUrl\)/)
  const workspace = read('app/components/canvas/CanvasWorkspace.vue')
  assert.match(workspace, /@dragover\.prevent @drop="onDrop"/)
  assert.match(workspace, /uploadAPI\.image\(file\) : await uploadAPI\.video\(file\)/)
  assert.match(workspace, /:image-assets="imageAssets"/)
  assert.match(workspace, /source_url: uploaded\.url/)
  const sample = read('app/utils/canvas-sample.ts')
  assert.match(sample, /export function sampleCanvasGraph/)
  assert.match(sample, /export function sampleTexts/)
  assert.match(sample, /source_port: 'text', target_node_id: 'sample-image'/)
  assert.match(sample, /source_port: 'text', target_node_id: 'sample-model'/)
  assert.match(sample, /source_port: 'text', target_node_id: 'sample-combo'/)
  assert.match(sample, /source_port: 'text', target_node_id: 'sample-video'/)
  assert.match(sample, /source_port: 'text', target_node_id: 'sample-fusion'/)
  assert.match(sample, /source_port: 'text', target_node_id: 'sample-frames'/)
})

test('官方教程画布：默认落地管理页，产品图→模特→合成图→视频六链路示例齐备', () => {
  const sample = read('app/utils/canvas-sample.ts')
  assert.match(sample, /example_url: '\/tutorial\/official-product\.jpg'/)
  assert.match(sample, /example_url: '\/tutorial\/official-model\.jpg'/)
  assert.match(sample, /example_url: '\/tutorial\/official-combo\.jpg'/)
  assert.match(sample, /example_url: '\/tutorial\/official-video\.mp4'/)
  assert.match(sample, /example_url: '\/tutorial\/official-video-fusion\.mp4'/)
  assert.match(sample, /example_url: '\/tutorial\/official-video-frames\.mp4'/)
  assert.match(sample, /example_poster: '\/tutorial\/official-fusion-poster\.jpg'/)
  const node = read('app/components/canvas/CanvasNode.vue')
  assert.match(node, /v-else-if="exampleUrl" class="cn-source is-example"/)
  assert.match(node, /params\?\.example_url === 'string'/)
  assert.match(node, /:poster="examplePoster \? mediaUrl\(examplePoster\) : undefined"/)
  assert.match(node, /params\?\.example_poster === 'string'/)
  assert.match(node, /cn-example-badge/)
  assert.match(node, /t\('canvas\.exampleBadge'\)/)
  // 示例仅展示：参考图集合仍只认 source_url，不污染生成/反推图源
  const workspace = read('app/components/canvas/CanvasWorkspace.vue')
  assert.match(workspace, /node\.params\?\.source_url === 'string'/)
  for (const asset of ['official-product.jpg', 'official-model.jpg', 'official-combo.jpg', 'official-video.mp4', 'official-video-fusion.mp4', 'official-video-frames.mp4', 'official-compass.jpg', 'official-climber.jpg', 'official-peak.jpg', 'official-stand.jpg', 'official-sit.jpg', 'official-fusion-poster.jpg']) {
    assert.ok(statSync(new URL(`public/tutorial/${asset}`, root)).size > 0, asset)
  }
  for (const file of ['zh.ts', 'en.ts', 'zh-canvas.ts', 'en-canvas.ts']) {
    const source = read(`app/i18n/locales/${file}`)
    assert.match(source, /exampleBadge:/, `${file} missing canvas.exampleBadge`)
    assert.match(source, /sampleTitle: '(官方教程画布|Official tutorial canvas)'/, `${file} sampleTitle not renamed`)
  }
})

test('官方教程默认提示词对齐官方示例范式：产品图→模特→合成图→种草视频 + 结构化摄影标签', () => {
  for (const file of ['zh.ts', 'en.ts', 'zh-canvas.ts', 'en-canvas.ts']) {
    const source = read(`app/i18n/locales/${file}`)
    assert.match(source, /sampleImageLabel: '(产品图|Product shot)'/, `${file} sampleImageLabel`)
    assert.match(source, /sampleRoleLabel: '(角色设定|Character brief)'/, `${file} sampleRoleLabel`)
    assert.match(source, /sampleModelLabel: '(模特图|Model portrait)'/, `${file} sampleModelLabel`)
    assert.match(source, /sampleComboLabel: '(种草合成图|Seeding composite)'/, `${file} sampleComboLabel`)
    assert.match(source, /sampleVideoLabel: '(种草视频|Seeding video)'/, `${file} sampleVideoLabel`)
    assert.match(source, /sampleFusionLabel: '(多图融合视频|Multi-ref fusion video)'/, `${file} sampleFusionLabel`)
    assert.match(source, /sampleFramesLabel: '(首尾帧视频|First-last frame video)'/, `${file} sampleFramesLabel`)
    assert.match(source, /sampleImagePrompt: /, `${file} missing sampleImagePrompt`)
    assert.match(source, /sampleRoleText: /, `${file} missing sampleRoleText`)
    assert.match(source, /sampleComboPrompt: /, `${file} missing sampleComboPrompt`)
    assert.match(source, /sampleVideoPrompt: /, `${file} missing sampleVideoPrompt`)
    assert.match(source, /sampleFusionPrompt: /, `${file} missing sampleFusionPrompt`)
    assert.match(source, /sampleFramesPrompt: /, `${file} missing sampleFramesPrompt`)
  }
  const zh = read('app/i18n/locales/zh-canvas.ts')
  assert.match(zh, /85mm镜头/)
  assert.match(zh, /浅景深/)
  assert.match(zh, /慢推运镜/)
  assert.match(zh, /角色设定→模特图/)
  assert.match(zh, /3 秒种草视频/)
  assert.match(zh, /多图融合提示词→多图融合视频/)
  assert.match(zh, /首尾帧提示词→首尾帧视频/)
  assert.match(zh, /首帧为美女立于橡木圆桌旁，尾帧为同一美女优雅坐到桌前/)
  const en = read('app/i18n/locales/en-canvas.ts')
  assert.match(en, /85mm lens/)
  assert.match(en, /shallow depth of field/)
  assert.match(en, /slow push-in/)
  assert.match(en, /character brief → model portrait/)
  assert.match(en, /3s seeding video/)
  assert.match(en, /fusion prompt → multi-ref fusion video/)
  assert.match(en, /frames prompt → first-last-frame video/)
  assert.match(en, /first frame a beautiful woman standing beside the round oak table/)
})

test('官方教程视频统一 3s，编辑器态隐藏大标题区压缩头部', () => {
  const sample = read('app/utils/canvas-sample.ts')
  assert.match(sample, /duration: 3/)
  assert.doesNotMatch(sample, /duration: 5/)
  const page = read('app/pages/canvas.vue')
  assert.match(page, /:class="\{ 'is-editor': !managing \}"/)
  assert.match(page, /:class="\{ 'is-compact': !managing \}"/)
  assert.match(page, /<div v-if="managing">/)
  assert.match(page, /<span v-else class="cp-compact-title">/)
  assert.match(page, /<div v-if="managing" class="cp-seal"/)
  const pageCss = read('app/assets/styles/canvas-page.css')
  assert.match(pageCss, /\.canvas-page\.is-editor \{ gap: 10px; padding: 12px 20px 16px; \}/)
  assert.match(pageCss, /\.cp-hero\.is-compact/)
  const switcherCss = read('app/assets/styles/canvas-switcher.css')
  assert.match(switcherCss, /\.cs-title-row > div:first-child \{ display: flex/)
})

test('官方教程每用户幂等初始化：前端走 tutorial 端点，不再每次新建', () => {
  const api = read('app/api/canvas.ts')
  assert.match(api, /openTutorial: \(title: string, graph: CanvasGraph\) => api\.post<CanvasDetail>\(`\$\{base\}\/tutorial`, \{ title, graph \}\)/)
  const page = read('app/pages/canvas.vue')
  assert.match(page, /async function openTutorial\(\)/)
  assert.match(page, /if \(tutorialBusy\.value\) return/)
  const manager = read('app/components/canvas/CanvasManager.vue')
  assert.doesNotMatch(manager, /createSample/)
  assert.match(manager, /cm-official/)
  const doc = read('app/composables/useCanvasDocument.ts')
  assert.doesNotMatch(doc, /sampleCanvasGraph/)
})

test('反推提示词回填文本节点，无入边时自动接为提示词源', () => {
  assert.match(inspector, /v-if="node\.type === 'image'" class="ci-reverse"/)
  assert.match(inspector, /:disabled="reversing \|\| !canReverse" @click="\$emit\('reverse'\)"/)
  assert.match(inspector, /const canReverse = computed\(\(\) => !!sourceUrl\.value \|\| !!props\.job\?\.outputs\?\.length\)/)
  assert.match(workspace, /@reverse="reversePrompt"/)
  assert.match(workspace, /:reversing="reversing"/)
  assert.match(workspace, /canvasAPI\.reversePrompt\(documentState\.currentId\.value, node\.id\)/)
  assert.match(workspace, /graphState\.addNode\('text', position\.x, position\.y\)/)
  assert.match(workspace, /label: t\('canvas\.reverseNodeLabel'\), text: prompt/)
  assert.match(workspace, /if \(!isLinked\(node\.id\)\) graphState\.connect\(created\.id, node\.id\)/)
  for (const locale of ['zh', 'en']) {
    const source = read(`app/i18n/locales/${locale}.ts`)
    for (const key of ['reversePrompt', 'reversing', 'reverseHint', 'reverseNodeLabel', 'reverseDone', 'reverseFailed']) {
      assert.match(source, new RegExp(`${key}: `), `${locale}.ts missing canvas.${key}`)
    }
  }
})

test('画布删除确认用画布风格浮层：无原生 confirm，Esc/Enter、焦点与滚动锁定齐备', () => {
  const dialog = read('app/components/canvas/CanvasConfirmDialog.vue')
  assert.match(dialog, /Teleport to="body"/)
  assert.match(dialog, /role="alertdialog" aria-modal="true"/)
  assert.match(dialog, /@click\.self="emit\('cancel'\)"/)
  assert.match(dialog, /if \(props\.loading\) return/)
  assert.match(dialog, /if \(event\.key === 'Escape'\) emit\('cancel'\)/)
  assert.match(dialog, /if \(event\.key === 'Enter'\) emit\('confirm'\)/)
  assert.match(dialog, /cancelBtn\.value\?\.focus\(\)/)
  assert.match(dialog, /document\.body\.style\.overflow = active \? 'hidden' : ''/)
  assert.match(dialog, /window\.removeEventListener\('keydown', onKeydown\)/)
  const switcher = read('app/components/canvas/CanvasSwitcher.vue')
  assert.match(switcher, /confirming\.value = true/)
  assert.match(switcher, /@confirm="confirming = false; emit\('remove'\)"/)
  const workspace = read('app/components/canvas/CanvasWorkspace.vue')
  assert.match(workspace, /if \(!\(target instanceof Element\)\) return/)
  assert.match(workspace, /if \(target\.closest\('\[aria-modal="true"\]'\)\) return/)
  for (const file of ['CanvasManager.vue', 'CanvasSwitcher.vue', 'CanvasConfirmDialog.vue']) {
    assert.doesNotMatch(read(`app/components/canvas/${file}`), /window\.confirm|window\.alert/)
  }
  for (const file of ['zh.ts', 'en.ts', 'zh-canvas.ts', 'en-canvas.ts']) {
    const source = read(`app/i18n/locales/${file}`)
    for (const key of ['deleteDialogTitle', 'deleteDialogMessage', 'deleteAction', 'deleting', 'confirmHint']) {
      assert.match(source, new RegExp(`${key}:`), `${file} missing canvas.${key}`)
    }
  }
  // 删除契约：生成产物随画布一并清理，不再承诺“产物不受影响”
  for (const file of ['zh.ts', 'zh-canvas.ts']) {
    const source = read(`app/i18n/locales/${file}`)
    assert.match(source, /deleteDialogMessage: '[^']*一并清理/)
    assert.match(source, /deleteListConfirm: '[^']*一并清理/)
  }
  for (const file of ['en.ts', 'en-canvas.ts']) {
    const source = read(`app/i18n/locales/${file}`)
    assert.match(source, /deleteDialogMessage: '[^']*removed as well/)
    assert.match(source, /deleteListConfirm: '[^']*removed as well/)
  }
})

test('节点卡片展示参考图/首尾帧缩略条：真实参数优先，教程示例兜底标「示例」', () => {
  const node = read('app/components/canvas/CanvasNode.vue')
  assert.match(node, /const referenceShots = computed/)
  assert.match(node, /v-if="referenceShots\.length" class="cn-refs"/)
  assert.match(node, /referenceShots\.slice\(0, 4\)/)
  assert.match(node, /referenceShots\.length > 4/)
  assert.match(node, /'is-example': shot\.example/)
  // 首帧/尾帧与多图参考：用户自己配置的优先，示例参数仅展示不参与提交
  assert.match(node, /params\.first_frame_url\) \|\| str\(params\.example_first_frame_url/)
  assert.match(node, /params\.last_frame_url\) \|\| str\(params\.example_last_frame_url/)
  assert.match(node, /'reference_images' : 'reference_image_urls'/)
  assert.match(node, /refs\.length \? refs : exampleRefs/)
  assert.match(node, /t\('canvas\.firstFrame'\)/)
  assert.match(node, /t\('canvas\.lastFrame'\)/)
  assert.match(node, /t\('canvas\.referenceTag'\)/)
  assert.match(node, /t\('canvas\.exampleShort'\)/)
  const css = read('app/assets/styles/canvas-node.css')
  assert.match(css, /\.cn-refs \{/)
  assert.match(css, /\.cn-ref\.is-example img \{ border-style: dashed/)
  assert.match(css, /\.cn-ref-more \{/)
  // 教程模板：融合/首尾帧节点内置示例参考，新副本开箱可见参考图
  const sample = read('app/utils/canvas-sample.ts')
  assert.match(sample, /example_reference_urls: \['\/tutorial\/official-compass\.jpg', '\/tutorial\/official-climber\.jpg', '\/tutorial\/official-peak\.jpg'\]/)
  assert.match(sample, /example_first_frame_url: '\/tutorial\/official-stand\.jpg'/)
  assert.match(sample, /example_last_frame_url: '\/tutorial\/official-sit\.jpg'/)
  for (const file of ['zh.ts', 'en.ts', 'zh-canvas.ts', 'en-canvas.ts']) {
    const source = read(`app/i18n/locales/${file}`)
    for (const key of ['firstFrame', 'lastFrame', 'referenceTag', 'exampleShort']) {
      assert.match(source, new RegExp(`${key}: `), `${file} missing canvas.${key}`)
    }
  }
  for (const file of ['zh.ts', 'zh-canvas.ts']) {
    assert.match(read(`app/i18n/locales/${file}`), /参考图与首\/尾帧会直接展示在节点卡片上/, `${file} guide step 7`)
  }
  for (const file of ['en.ts', 'en-canvas.ts']) {
    assert.match(read(`app/i18n/locales/${file}`), /show as thumbnails on the node card/, `${file} guide step 7`)
  }
})

test('画布生成图存到项目资产：上传复制链 + 建档回写，独立于画布级联清理', () => {
  assert.match(output, /v-if="output\.kind === 'image'" type="button" :disabled="!url" :title="t\('canvas\.saveToProject'\)"/)
  assert.match(output, /<CanvasSaveToProjectDialog/)
  assert.match(output, /nodeName\?: string/)
  assert.match(output, /:default-name="nodeName \|\| t\('canvas\.saveDefaultName'\)"/)
  assert.match(node, /:node-name="node\.label"/)
  const dialog = read('app/components/canvas/CanvasSaveToProjectDialog.vue')
  assert.match(dialog, /Teleport to="body"/)
  assert.match(dialog, /role="dialog" aria-modal="true"/)
  assert.match(dialog, /if \(event\.key === 'Escape'\) onCancel\(\)/)
  assert.match(dialog, /document\.body\.style\.overflow = active \? 'hidden' : ''/)
  assert.match(dialog, /cancelBtn\.value\?\.focus\(\)/)
  // script 内 ref 必须 .value 访问（模板自动解包不适用于 script），防 name.trim 抛 TypeError
  assert.match(dialog, /!name\.value\.trim\(\)\) return/)
  // 产物 blob 经上传链复制进 uploads 租户目录（独立登记/配额），再建档 + 回写图片路径
  assert.match(dialog, /fetchPlaygroundOutput\(props\.contentUrl\)/)
  assert.match(dialog, /uploadAPI\.image\(file\)/)
  assert.match(dialog, /dramaAPI\.list\(\{ page: 1, page_size: 100 \}\)/)
  assert.match(dialog, /sceneAPI\.create\(\{ drama_id: dramaId\.value, location: trimmed \}\)/)
  assert.match(dialog, /propAPI\.create\(\{ drama_id: dramaId\.value, name: trimmed \}\)/)
  assert.match(dialog, /characterAPI\.create\(\{ drama_id: dramaId\.value, name: trimmed \}\)/)
  assert.match(dialog, /image_url: uploaded\.path, local_path: uploaded\.path/)
  assert.match(dialog, /characterAPI\.update\(created\.id, payload\)/)
  const css = read('app/assets/styles/canvas-save-dialog.css')
  assert.match(css, /\.csd-scrim \{/)
  assert.match(css, /\.csd-type\.is-active/)
  for (const file of ['zh.ts', 'en.ts', 'zh-canvas.ts', 'en-canvas.ts']) {
    const source = read(`app/i18n/locales/${file}`)
    for (const key of ['saveToProject', 'saveToProjectTitle', 'saveToProjectHint', 'saveProject', 'saveType', 'saveTypeCharacter', 'saveTypeScene', 'saveTypeProp', 'saveName', 'saveDefaultName', 'savingToProject', 'saveToProjectDone', 'saveToProjectFailed', 'saveProjectsLoading', 'saveProjectsFailed', 'saveNoProjects']) {
      assert.match(source, new RegExp(`${key}: `), `${file} missing canvas.${key}`)
    }
  }
})

test('迭代十一：融合示例改罗盘/登山者/山峰三图，首尾帧改站姿→坐姿，提示词四文件同步', () => {
  const sample = read('app/utils/canvas-sample.ts')
  assert.match(sample, /example_poster: '\/tutorial\/official-fusion-poster\.jpg'/)
  assert.match(sample, /example_poster: '\/tutorial\/official-stand\.jpg'/)
  for (const file of ['zh.ts', 'en.ts', 'zh-canvas.ts', 'en-canvas.ts']) {
    const source = read(`app/i18n/locales/${file}`)
    const fusion = source.match(/sampleFusionPrompt: '([^']*)'/)?.[1] || ''
    const frames = source.match(/sampleFramesPrompt: '([^']*)'/)?.[1] || ''
    if (file.startsWith('zh')) {
      assert.ok(fusion.includes('罗盘') && fusion.includes('登山者') && fusion.includes('雪峰'), `${file} fusion prompt`)
      assert.ok(frames.includes('站') && frames.includes('坐') && frames.includes('桌'), `${file} frames prompt`)
    } else {
      assert.ok(/compass/.test(fusion) && /climber/.test(fusion) && /peak/.test(fusion), `${file} fusion prompt`)
      assert.ok(/standing/.test(frames) && /seated/.test(frames) && /table/.test(frames), `${file} frames prompt`)
    }
    // 旧连衣裙范式文案不得残留在融合/首尾帧提示词
    assert.ok(!fusion.includes('连衣裙') && !fusion.includes('dress'), `${file} fusion stale`)
    assert.ok(!frames.includes('半身') && !frames.includes('half-body'), `${file} frames stale`)
  }
})
