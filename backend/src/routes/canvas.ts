/*
 * Drama Mill — AI 短剧生成平台
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */
import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import {
  createCanvas, deleteCanvas, getCanvas, listCanvases, renameCanvas, saveCanvasGraph,
} from '../services/canvas-service.js'
import { generateCanvasNode, reconcileCanvasNode } from '../services/canvas-generation.js'
import { CanvasError, canvasErrorResponse } from '../services/canvas-errors.js'
import { openApiErrorResponse } from '../services/open-api-errors.js'
import { canvasPrincipal } from '../services/playground-principal.js'
import { readOpenApiJson } from './open-api-body.js'

const canvas = new Hono()
canvas.onError((err, c) => {
  if (err instanceof CanvasError) return canvasErrorResponse(c, err)
  return openApiErrorResponse(c, err, randomUUID())
})

canvas.get('/canvases', async c => c.json(await listCanvases(
  canvasPrincipal(c), Number(c.req.query('limit')) || 50,
)))

canvas.post('/canvases', async c => c.json(
  await createCanvas(canvasPrincipal(c), await readOpenApiJson(c)), 201,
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

export default canvas
