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

/** 当前工作室成员列表、角色变更与移除。 */
import { Hono } from 'hono'
import { badRequest, success } from '../utils/response.js'
import { projectActor, type WorkspaceRole } from '../utils/workspace-scope.js'
import { listWorkspaceMembers, removeMember, updateMemberRole } from '../services/workspace-memberships.js'

const app = new Hono()

app.get('/', async (c) => success(c, { items: await listWorkspaceMembers(c.get('workspace').id) }))

app.put('/:userId', async (c) => {
  const userId = Number(c.req.param('userId'))
  const body = await c.req.json().catch(() => ({}))
  if (!Number.isInteger(userId) || userId <= 0) return badRequest(c, 'userId 无效')
  const role = body.role as WorkspaceRole
  return success(c, await updateMemberRole(projectActor(c), userId, role))
})

app.delete('/:userId', async (c) => {
  const userId = Number(c.req.param('userId'))
  if (!Number.isInteger(userId) || userId <= 0) return badRequest(c, 'userId 无效')
  return success(c, await removeMember(projectActor(c), userId))
})

export default app
