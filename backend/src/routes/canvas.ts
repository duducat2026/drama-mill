/*
 * Drama Mill — AI 短剧生成平台
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */
import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import {
  createCanvas, deleteCanvas, getCanvas, listCanvases, openTutorialCanvas, renameCanvas, saveCanvasGraph,
} from '../services/canvas-service.js'
import { generateCanvasNode, reconcileCanvasNode } from '../services/canvas-generation.js'
import { reverseCanvasImagePrompt } from '../services/canvas-reverse-prompt.js'
import { CanvasError, canvasErrorResponse } from '../services/canvas-errors.js'
import { openApiErrorResponse } from '../services/open-api-errors.js'
import { canvasPrincipal } from '../services/playground-principal.js'
import { readOpenApiJson } from './open-api-body.js'

const canvas = new Hono()
canvas.onError((err, c) => {
  if (err instanceof CanvasError) return canvasErrorResponse(c, err)
  return openApiErrorResponse(c, err, randomUUID())
})

canvas.get('/canvases', async c => c.json(await listCanvases(canvasPrincipal(c), {
  page: Number(c.req.query('page')) || 1,
  pageSize: Number(c.req.query('page_size')) || 20,
  keyword: c.req.query('keyword') || '',
})))

canvas.post('/canvases', async c => c.json(
  await createCanvas(canvasPrincipal(c), await readOpenApiJson(c)), 201,
))

// 官方教程幂等初始化：已有自己的教程画布则直接返回，不重复创建
canvas.post('/canvases/tutorial', async c => c.json(
  await openTutorialCanvas(canvasPrincipal(c), await readOpenApiJson(c)),
))

canvas.get('/canvases/:id', async c => c.json(await getCanvas(canvasPrincipal(c), c.req.param('id'))))

canvas.put('/canvases/:id', async c => c.json(await saveCanvasGraph(
  canvasPrincipal(c), c.req.param('id'), await readOpenApiJson(c),
)))

canvas.patch('/canvases/:id', async c => c.json(await renameCanvas(
  canvasPrincipal(c), c.req.param('id'), await readOpenApiJson(c),
)))

canvas.delete('/canvases/:id', async c => c.json(await deleteCanvas(
  canvasPrincipal(c), c.req.param('id'), c.req.query('expected_revision'),
)))

canvas.post('/canvases/:id/nodes/:nodeId/generate', async c => c.json(
  await generateCanvasNode(canvasPrincipal(c), c.req.param('id'), c.req.param('nodeId'), await readOpenApiJson(c)), 202,
))

canvas.post('/canvases/:id/nodes/:nodeId/reconcile', async c => c.json(await reconcileCanvasNode(
  canvasPrincipal(c), c.req.param('id'), c.req.param('nodeId'), await readOpenApiJson(c),
)))

canvas.post('/canvases/:id/nodes/:nodeId/reverse-prompt', async c => c.json(
  await reverseCanvasImagePrompt(canvasPrincipal(c), c.req.param('id'), c.req.param('nodeId')),
))

export default canvas
