/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { Hono } from 'hono'
import { requireOpenApiScope } from '../../../middleware/open-api-auth.js'
import { assertOpenApiEnabled } from '../../../services/open-api-config.js'
import { precheckOpenRequest } from '../../../services/open-api-precheck.js'
import { getOpenJob, submitOpenJob } from '../../../services/open-api-jobs.js'
import { extractOpenJobKind, readOpenApiJson } from '../../open-api-body.js'

const jobs = new Hono()

jobs.post('/precheck', async c => {
  assertOpenApiEnabled()
  const principal = c.get('openPrincipal')
  requireOpenApiScope(principal, 'jobs:precheck')
  const { kind, payload } = extractOpenJobKind(await readOpenApiJson(c))
  return c.json(await precheckOpenRequest(principal, kind, payload))
})

jobs.post('/images', async c => {
  assertOpenApiEnabled()
  const principal = c.get('openPrincipal')
  requireOpenApiScope(principal, 'jobs:submit')
  return c.json(await submitOpenJob(principal, 'image', await readOpenApiJson(c)), 202)
})

jobs.post('/videos', async c => {
  assertOpenApiEnabled()
  const principal = c.get('openPrincipal')
  requireOpenApiScope(principal, 'jobs:submit')
  return c.json(await submitOpenJob(principal, 'video', await readOpenApiJson(c)), 202)
})

jobs.get('/:job_id', async c => {
  const principal = c.get('openPrincipal')
  requireOpenApiScope(principal, 'jobs:read')
  return c.json(await getOpenJob(principal, c.req.param('job_id')))
})

export default jobs
