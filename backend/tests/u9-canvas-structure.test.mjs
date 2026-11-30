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
