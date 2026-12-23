import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CANVAS_MAX_EDGES, CANVAS_MAX_GRAPH_BYTES, CANVAS_MAX_NODES,
  canvasGraphHash, effectiveNodePrompt, validateCanvasGraph,
} from '../src/services/canvas-validation.ts'

const root = new URL('..', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

const textNode = {
  id: 'text-1', type: 'text', label: 'Prompt', x: 0, y: 0, width: 300, height: 220, text: '雨夜霓虹',
}
const imageNode = {
  id: 'image-1', type: 'image', label: 'Image', x: 420, y: 0, width: 320, height: 300,
  prompt: '本地提示词', model: 'image-model', params: { size: '1920x1080', reference_images: [] },
}
const graph = {
  schema_version: 1,
  nodes: [textNode, imageNode],
  edges: [{ id: 'edge-1', source_node_id: 'text-1', source_port: 'text', target_node_id: 'image-1', target_port: 'prompt' }],
  viewport: { x: 80, y: 60, zoom: 1 },
}

test('画布 Drizzle schema 与 MySQL DDL 保持表、容量和索引一致', () => {
  const schema = read('src/db/schema-canvas.ts')
  const ddl = read('src/db/mysql-schema-canvas.ts')
  assert.match(schema, /export const canvasDocuments = mysqlTable/)
  assert.match(schema, /export const canvasNodeBindings = mysqlTable/)
  assert.match(schema, /mediumtext\('graph_json'\)/)
  assert.match(schema, /primaryKey\(\{ columns: \[t\.canvasId, t\.nodeId\] \}\)/)
  assert.match(schema, /uniqueIndex\('uk_canvas_binding_token'\)/)
  assert.match(ddl, /graph_json MEDIUMTEXT/)
  assert.match(ddl, /PRIMARY KEY \(canvas_id, node_id\)/)
  assert.match(ddl, /UNIQUE KEY uk_canvas_binding_token/)
  assert.match(ddl, /idx_canvas_documents_owner_updated/)
  assert.match(ddl, /idx_canvas_binding_job/)
})

test('画布校验限制节点、连线、JSON 容量、坐标和缩放', () => {
  assert.equal(CANVAS_MAX_NODES, 200)
  assert.equal(CANVAS_MAX_EDGES, 300)
  assert.equal(CANVAS_MAX_GRAPH_BYTES, 512 * 1024)
  assert.deepEqual(validateCanvasGraph(graph), graph)
  assert.throws(() => validateCanvasGraph({ ...graph, viewport: { x: 0, y: 0, zoom: 2.6 } }), /视口缩放/)
  assert.throws(() => validateCanvasGraph({ ...graph, nodes: [{ ...textNode, text: 'x'.repeat(8001) }, imageNode] }), /文本内容/)
  assert.throws(() => validateCanvasGraph({ ...graph, nodes: Array.from({ length: 201 }, (_, i) => ({ ...textNode, id: `text-${i}` })), edges: [] }), /节点数量/)
})

test('连线只允许文本到图片/视频，且每个生成节点最多一条输入', () => {
  const edge = graph.edges[0]
  assert.throws(() => validateCanvasGraph({ ...graph, edges: [{ ...edge, source_node_id: 'image-1', target_node_id: 'text-1' }] }), /连线类型/)
  assert.throws(() => validateCanvasGraph({
    ...graph,
    nodes: [...graph.nodes, { ...imageNode, id: 'image-2' }],
    edges: [edge, { ...edge, id: 'edge-2' }],
  }), /重复/)
  assert.throws(() => validateCanvasGraph({ ...graph, edges: [{ ...edge, source_port: 'prompt' }] }), /端口/)
})

test('有效提示词优先使用上游文本，graph hash 对键顺序稳定', () => {
  assert.equal(effectiveNodePrompt(graph, imageNode), '雨夜霓虹')
  assert.equal(effectiveNodePrompt({ ...graph, edges: [] }, imageNode), '本地提示词')
  const reordered = {
    viewport: { zoom: 1, y: 60, x: 80 },
    edges: graph.edges.map(edge => Object.fromEntries(Object.entries(edge).reverse())),
    nodes: graph.nodes.map(node => Object.fromEntries(Object.entries(node).reverse())),
    schema_version: 1,
  }
  assert.equal(canvasGraphHash(graph), canvasGraphHash(reordered))
})

test('CRUD 使用行锁、revision 与 graph hash，冲突不会静默覆盖', () => {
  const service = read('src/services/canvas-service.ts')
  assert.match(service, /\.for\('update'\)/)
  assert.match(service, /if \(row\.revision !== expected\)/)
  assert.match(service, /if \(row\.graphHash === hash\) return detail\(row\)/)
  assert.match(service, /revisionConflict\(\)/)
  assert.match(service, /revision: row\.revision \+ 1/)
  assert.match(service, /deletedAt: now\(\)/)
  assert.match(service, />= 100/)
})

test('租户隔离按用户与工作室判定，个人工作室兼容历史 NULL', () => {
  const service = read('src/services/canvas-service.ts')
  assert.match(service, /row\.userId !== principal\.userId/)
  assert.match(service, /principal\.workspaceType === 'personal'/)
  assert.match(service, /row\.workspaceId == null \|\| row\.workspaceId === principal\.workspaceId/)
  assert.match(service, /return row\.workspaceId === principal\.workspaceId/)
  assert.match(service, /canvasNotFound\(\)/)
  assert.doesNotMatch(service, /CANVAS_FORBIDDEN/)
})

test('生成请求从已保存 graph 重建，稳定 token 支持重放与对账', () => {
  const generation = read('src/services/canvas-generation.ts')
  assert.match(generation, /prompt: effectiveNodePrompt\(graph, node\)/)
  assert.match(generation, /user_data: \{ canvas_id: canvasId, node_id: node\.id, version: input\.expectedRevision \}/)
  assert.match(generation, /if \(current\?\.clientToken === input\.clientToken\)/)
  assert.match(generation, /if \(current\.jobId\) return/)
  assert.match(generation, /NODE_BUSY/)
  assert.match(generation, /TOKEN_CONFLICT/)
  assert.match(generation, /submissionState: 'failed'/)
  assert.match(generation, /reconcileCanvasNode/)
  assert.match(generation, /findJobByToken/)
  assert.match(generation, /markSubmitted\(canvasId, nodeId, existing\.clientToken/)
})

test('画布路由覆盖 CRUD、生成与对账，并复用 Playground principal', () => {
  const routes = read('src/routes/canvas.ts')
  for (const route of [
    "canvas.get('/canvases'", "canvas.post('/canvases'", "canvas.get('/canvases/:id'",
    "canvas.put('/canvases/:id'", "canvas.patch('/canvases/:id'", "canvas.delete('/canvases/:id'",
    "canvas.post('/canvases/:id/nodes/:nodeId/generate'", "canvas.post('/canvases/:id/nodes/:nodeId/reconcile'",
    "canvas.post('/canvases/:id/nodes/:nodeId/reverse-prompt'",
  ]) assert.ok(routes.includes(route), route)
  const principal = read('src/services/playground-principal.ts')
  assert.match(principal, /workspaceId: workspace\.id/)
  assert.match(principal, /workspaceType: workspace\.type/)
  assert.match(principal, /apiKeyId: null/)
  assert.match(principal, /source: 'playground'/)
  assert.match(principal, /scopes: \[\.\.\.OPEN_API_SCOPES\]/)
})

test('画布请求体不进入日志或高频审计，产物仍走既有鉴权链路', () => {
  assert.match(read('src/middleware/logger.ts'), /PRIVATE_BODY_PATH[\s\S]*?playground\|canvas\|open-api/)
  assert.match(read('src/middleware/audit.ts'), /canvas/)
  const generation = read('src/services/canvas-generation.ts')
  assert.match(generation, /submitOpenJob\(principal, claim\.kind, claim\.raw\)/)
  assert.match(generation, /getOpenJob\(principal/)
  assert.doesNotMatch(generation, /localStorage|createObjectURL|content_url/)
})

test('画布列表 DB 翻页与标题检索，count 与列表同条件', () => {
  const service = read('src/services/canvas-service.ts')
  assert.ok(service.includes('like(schema.canvasDocuments.title, `%${likeLiteral(keyword)}%`)'))
  assert.match(service, /\.limit\(pageSize\)\.offset\(\(page - 1\) \* pageSize\)/)
  assert.match(service, /total: totalRow\?\.value \|\| 0, page, page_size: pageSize/)
  assert.match(service, /value\.replace\(\/\[\\\\%_\]\/g/)
  const routes = read('src/routes/canvas.ts')
  assert.match(routes, /c\.req\.query\('page_size'\)/)
  assert.match(routes, /c\.req\.query\('keyword'\)/)
})

test('参考素材接受平台 static 路径，提交前复核租户归属', () => {
  const validation = read('src/services/open-api-validation.ts')
  assert.ok(validation.includes(String.raw`/^\/?static\//`))
  assert.match(validation, /return value\.map\(item => refUrl\(item, field\)\)/)
  assert.match(validation, /params\.first_frame_url = refUrl\(body\.first_frame_url, 'first_frame_url'\)/)
  const ownership = read('src/services/reference-ownership.ts')
  assert.match(ownership, /'reference_images', 'reference_image_urls', 'reference_video_urls', 'reference_audio_urls'/)
  assert.match(ownership, /'image_url', 'first_frame_url', 'last_frame_url'/)
  assert.match(ownership, /values\.push\(`\/\$\{item\.trim\(\)\.replace\(\/\^\\\/\+\/, ''\)\}`\)/)
  assert.match(ownership, /REFERENCE_FORBIDDEN/)
  assert.match(ownership, /principal\.source !== 'playground'/)
  assert.match(ownership, /media\.userId === principal\.userId/)
  assert.match(ownership, /media\.workspaceId === principal\.workspaceId/)
  assert.match(read('src/services/open-api-jobs.ts'), /await assertLocalReferenceOwnership\(principal, prepared\.request\.params\)/)
})

test('图片节点反推提示词：素材优先产物回退，归属复核后走视觉文本链路', () => {
  const service = read('src/services/canvas-reverse-prompt.ts')
  assert.match(service, /if \(!node \|\| node\.type !== 'image'\) invalidCanvas/)
  assert.match(service, /node\.params\?\.source_url/)
  assert.match(service, /await assertLocalReferenceOwnership\(principal, \{ image_url: sourceUrl \}\)/)
  assert.match(service, /eq\(schema\.openJobs\.source, 'playground'\)/)
  assert.match(service, /eq\(schema\.openOutputs\.kind, 'image'\)/)
  assert.match(service, /IMAGE_NOT_READY/)
  assert.match(service, /normalizeReferenceImages\(\[source\]\)/)
  assert.match(service, /getTextConfig\(userId, workspaceId\)/)
  assert.match(service, /withTextSlot/)
  assert.match(service, /type: 'image_url', image_url: \{ url: dataUrl \}/)
  assert.match(service, /REVERSE_FAILED/)
  assert.match(service, /ownsCanvas\(canvas, principal\)/)
  assert.match(read('src/routes/canvas.ts'), /reverseCanvasImagePrompt\(canvasPrincipal\(c\), c\.req\.param\('id'\), c\.req\.param\('nodeId'\)\)/)
})

test('官方教程画布每用户幂等初始化：标记列、行锁查重、路由与 DTO', () => {
  const schema = read('src/db/schema-canvas.ts')
  const ddl = read('src/db/mysql-schema-canvas.ts')
  const migrations = read('src/db/migrations-columns.ts')
  assert.match(schema, /tinyint\('is_tutorial'\)\.notNull\(\)\.default\(0\)/)
  assert.match(ddl, /is_tutorial TINYINT NOT NULL DEFAULT 0/)
  assert.match(migrations, /ensureColumn\(pool, 'canvas_documents', 'is_tutorial'/)
  const service = read('src/services/canvas-service.ts')
  assert.match(service, /export async function openTutorialCanvas/)
  assert.match(service, /eq\(schema\.canvasDocuments\.isTutorial, 1\)/)
  assert.match(service, /if \(existing\) return detail\(existing\)/)
  assert.match(service, /isTutorial: 1/)
  assert.match(service, /isTutorial: 0/)
  const routes = read('src/routes/canvas.ts')
  assert.ok(routes.includes("canvas.post('/canvases/tutorial'"))
  const dto = read('src/services/canvas-dto.ts')
  assert.match(dto, /is_tutorial: row\.isTutorial === 1/)
})

test('删除画布级联清理生成产物：忙碌拦截、user_data 溯源、登记撤销与磁盘回收', () => {
  const cleanup = read('src/services/canvas-cleanup.ts')
  assert.match(cleanup, /eq\(schema\.openJobs\.source, 'playground'\)/)
  assert.match(cleanup, /isNull\(schema\.openJobs\.apiKeyId\)/)
  assert.match(cleanup, /jobCanvasId\(row\.userDataJson\) === canvasId/)
  assert.match(cleanup, /ACTIVE_JOB_STATUSES\.includes\(job\.status\)/)
  assert.match(cleanup, /binding\.submissionState === 'pending'/)
  assert.match(cleanup, /CANVAS_BUSY/)
  assert.match(cleanup, /rel\.startsWith\(`static\/\$\{category\}\/\$\{userId\}\/`\)/)
  assert.match(cleanup, /thumbPathFor\(rel\) : posterPathFor\(rel\)/)
  assert.match(cleanup, /markMediaDeleted\(target\)/)
  assert.match(cleanup, /rm\(getAbsolutePath\(target\), \{ force: true \}\)/)
  const service = read('src/services/canvas-service.ts')
  assert.match(service, /const jobs = await canvasJobs\(tx, principal, id\)/)
  assert.match(service, /assertCanvasIdle\(jobs, nodeBindings\)/)
  assert.match(service, /tx\.delete\(schema\.canvasNodeBindings\)/)
  assert.match(service, /tx\.delete\(schema\.openOutputs\)/)
  assert.match(service, /await purgeCanvasOutputFiles\(outputs, principal\.userId\)/)
  // 作业行与计费保留供审计；文件回收在事务提交后，磁盘失败不回滚删除
  assert.doesNotMatch(service, /tx\.delete\(schema\.openJobs\)/)
  assert.ok(service.indexOf('return artifacts') < service.indexOf('purgeCanvasOutputFiles(outputs'))
})

test('生成请求剥离展示专有参数：example_* 与 source_url 不进 OpenAPI 白名单校验', () => {
  const generation = read('src/services/canvas-generation.ts')
  assert.match(generation, /function generationParams\(params: Record<string, unknown> \| undefined\)/)
  assert.match(generation, /key !== 'source_url' && !key\.startsWith\('example_'\)/)
  assert.match(generation, /\.\.\.generationParams\(node\.params\)/)
  // 不得再原样展开节点 params，否则教程示例参数会触发「存在未知字段」400
  assert.doesNotMatch(generation, /\.\.\.\(node\.params \|\| \{\}\)/)
})
