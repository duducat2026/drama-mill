/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { Hono } from 'hono'
import { requireOpenApiScope } from '../../../middleware/open-api-auth.js'
import { readOwnedOpenOutput } from '../../../services/open-api-outputs.js'
import { openOutputContentResponse } from '../../open-output-content.js'

const outputs = new Hono()

outputs.get('/:job_id/outputs/:output_id/content', async c => {
  const principal = c.get('openPrincipal')
  requireOpenApiScope(principal, 'outputs:read')
  const file = await readOwnedOpenOutput(principal, c.req.param('job_id'), c.req.param('output_id'))
  return openOutputContentResponse(c, file)
})

export default outputs
