/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { randomUUID } from 'crypto'
import { Hono, type Context } from 'hono'
import { getOpenJob, listOpenJobs, submitOpenJob } from '../services/open-api-jobs.js'
import { precheckOpenRequest } from '../services/open-api-precheck.js'
import { readOwnedOpenOutput } from '../services/open-api-outputs.js'
import { openApiErrorResponse } from '../services/open-api-errors.js'
import { OPEN_API_SCOPES, type OpenApiPrincipal } from '../services/open-api-types.js'
import { extractOpenJobKind, readOpenApiJson } from './open-api-body.js'
import { openOutputContentResponse } from './open-output-content.js'
import { workspacesEnabled } from '../utils/workspace-scope.js'

function playgroundPrincipal(c: Context): OpenApiPrincipal {
  const user = c.get('user')
  const workspace = c.get('workspace')
  return {
    userId: user.id,
    username: user.username,
    workspaceId: workspacesEnabled() ? workspace.id : null,
    workspaceType: workspacesEnabled() ? workspace.type : null,
    apiKeyId: null,
    scopes: [...OPEN_API_SCOPES],
    requestId: randomUUID(),
    source: 'playground',
  }
}

const playground = new Hono()
playground.onError((err, c) => openApiErrorResponse(c, err, randomUUID()))

playground.post('/precheck', async c => {
  const { kind, payload } = extractOpenJobKind(await readOpenApiJson(c))
  return c.json(await precheckOpenRequest(playgroundPrincipal(c), kind, payload))
})

playground.post('/jobs', async c => {
  const { kind, payload } = extractOpenJobKind(await readOpenApiJson(c))
  return c.json(await submitOpenJob(playgroundPrincipal(c), kind, payload), 202)
})

playground.get('/jobs', async c => c.json(await listOpenJobs(
  playgroundPrincipal(c), Number(c.req.query('limit')) || 50,
)))

playground.get('/jobs/:job_id', async c => c.json(await getOpenJob(
  playgroundPrincipal(c), c.req.param('job_id'),
)))

playground.get('/jobs/:job_id/outputs/:output_id/content', async c => {
  const file = await readOwnedOpenOutput(playgroundPrincipal(c), c.req.param('job_id'), c.req.param('output_id'))
  return openOutputContentResponse(c, file)
})

export default playground
