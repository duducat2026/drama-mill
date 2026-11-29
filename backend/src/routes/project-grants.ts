/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/** 项目授权路由；挂在 /dramas 下，必须先于项目门面通配路由。 */
import { Hono } from 'hono'
import { badRequest, success } from '../utils/response.js'
import { projectActor } from '../utils/workspace-scope.js'
import { listProjectGrants, revokeProjectGrant, setProjectGrant } from '../services/project-grants.js'

const app = new Hono()

app.get('/:id/grants', async (c) => {
  const dramaId = Number(c.req.param('id'))
  if (!Number.isInteger(dramaId) || dramaId <= 0) return badRequest(c, '项目 ID 无效')
  return success(c, { items: await listProjectGrants(projectActor(c), dramaId) })
})

app.put('/:id/grants/:userId', async (c) => {
  const dramaId = Number(c.req.param('id'))
  const userId = Number(c.req.param('userId'))
  if (!Number.isInteger(dramaId) || dramaId <= 0 || !Number.isInteger(userId) || userId <= 0) return badRequest(c, '项目或成员 ID 无效')
  const body = await c.req.json().catch(() => ({}))
  return success(c, await setProjectGrant(projectActor(c), dramaId, userId, body))
})

app.delete('/:id/grants/:userId', async (c) => {
  const dramaId = Number(c.req.param('id'))
  const userId = Number(c.req.param('userId'))
  if (!Number.isInteger(dramaId) || dramaId <= 0 || !Number.isInteger(userId) || userId <= 0) return badRequest(c, '项目或成员 ID 无效')
  return success(c, await revokeProjectGrant(projectActor(c), dramaId, userId))
})

export default app
