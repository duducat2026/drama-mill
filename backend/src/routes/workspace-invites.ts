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

/** 当前工作室邀请管理，以及已登录用户的邀请预览/接受。 */
import { Hono } from 'hono'
import { signToken } from '../services/auth.js'
import { badRequest, created, success } from '../utils/response.js'
import { projectActor } from '../utils/workspace-scope.js'
import { claimsForWorkspace } from '../services/workspace-context.js'
import {
  acceptWorkspaceInvite, createWorkspaceInvite, listWorkspaceInvites, previewWorkspaceInvite, revokeWorkspaceInvite,
} from '../services/workspace-invites.js'
import { WorkspaceError } from '../services/workspace-memberships.js'

const app = new Hono()

app.get('/', async (c) => success(c, { items: await listWorkspaceInvites(projectActor(c)) }))

app.post('/', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  return created(c, await createWorkspaceInvite(projectActor(c), body))
})

app.delete('/:id', async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isInteger(id) || id <= 0) return badRequest(c, '邀请 ID 无效')
  return success(c, await revokeWorkspaceInvite(projectActor(c), id))
})

app.get('/:token/preview', async (c) => success(c, await previewWorkspaceInvite(c.req.param('token'))))

app.post('/:token/accept', async (c) => {
  const user = c.get('user')
  const result = await acceptWorkspaceInvite(user, c.req.param('token'))
  const claims = await claimsForWorkspace(user.id, result.workspace.id)
  if (!claims) throw new WorkspaceError(403, '邀请接受失败，请重新登录')
  return success(c, { ...result, token: signToken({ ...user, ...claims }) })
})

export default app
