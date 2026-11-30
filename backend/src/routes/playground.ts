/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { randomUUID } from 'crypto'
import { Hono } from 'hono'
import { getOpenJob, listOpenJobs, submitOpenJob } from '../services/open-api-jobs.js'
import { precheckOpenRequest } from '../services/open-api-precheck.js'
import { readOwnedOpenOutput } from '../services/open-api-outputs.js'
import { openApiErrorResponse } from '../services/open-api-errors.js'
import { canvasPrincipal } from '../services/playground-principal.js'
import { extractOpenJobKind, readOpenApiJson } from './open-api-body.js'
import { openOutputContentResponse } from './open-output-content.js'

const playground = new Hono()
playground.onError((err, c) => openApiErrorResponse(c, err, randomUUID()))

playground.post('/precheck', async c => {
  const { kind, payload } = extractOpenJobKind(await readOpenApiJson(c))
  return c.json(await precheckOpenRequest(canvasPrincipal(c), kind, payload))
})

playground.post('/jobs', async c => {
  const { kind, payload } = extractOpenJobKind(await readOpenApiJson(c))
  return c.json(await submitOpenJob(canvasPrincipal(c), kind, payload), 202)
})

playground.get('/jobs', async c => c.json(await listOpenJobs(
  canvasPrincipal(c), Number(c.req.query('limit')) || 50,
)))

playground.get('/jobs/:job_id', async c => c.json(await getOpenJob(
  canvasPrincipal(c), c.req.param('job_id'),
)))

playground.get('/jobs/:job_id/outputs/:output_id/content', async c => {
  const file = await readOwnedOpenOutput(canvasPrincipal(c), c.req.param('job_id'), c.req.param('output_id'))
  return openOutputContentResponse(c, file)
})

export default playground
