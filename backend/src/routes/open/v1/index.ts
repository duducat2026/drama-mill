/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { randomUUID } from 'crypto'
import { Hono } from 'hono'
import { openApiAuth } from '../../../middleware/open-api-auth.js'
import { openApiAudit } from '../../../middleware/open-api-audit.js'
import { openApiErrorResponse } from '../../../services/open-api-errors.js'
import jobs from './jobs.js'
import outputs from './outputs.js'
import { openApiDocument } from './openapi.js'

const openV1 = new Hono()
openV1.onError((err, c) => openApiErrorResponse(c, err, randomUUID()))
openV1.get('/openapi.json', c => c.json(openApiDocument))
openV1.use('*', openApiAuth)
openV1.use('*', openApiAudit)
openV1.route('/jobs', jobs)
openV1.route('/jobs', outputs)

export default openV1
