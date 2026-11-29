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

/**
 * U2 历史版本子路由（挂 /api/v1/assets）：sys_task completed 图片任务回放 +
 * 「设为当前」回滚；归属分流与造型路由同口径。
 */
import { Hono } from 'hono'
import { eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { badRequest, success } from '../utils/response.js'
import { getSubjectForActor, isAssetType, type AssetType } from '../services/subject-assets.js'
import { getProjectAssetForActor } from '../services/project-access.js'
import { projectActor, type ProjectActor } from '../utils/workspace-scope.js'
import { applyAssetVersion, listAssetVersions } from '../services/asset-versions.js'

const app = new Hono()

const toId = (v: string | undefined) => parseInt(v || '', 10) || 0

async function assertAsset(type: AssetType, id: number, actor: ProjectActor, capability: 'view' | 'edit' = 'view') {
  const table = type === 'character' ? schema.characters : type === 'scene' ? schema.scenes : schema.props
  const [row] = await db.select().from(table).where(eq(table.id, id))
  if (!row || row.dramaId == null) return getSubjectForActor(type, id, actor, capability)
  return getProjectAssetForActor(type, id, actor, capability)
}

app.get('/:type/:id/versions', async (c) => {
  const type = c.req.param('type')
  if (!isAssetType(type)) return badRequest(c, '资产类型无效')
  const id = toId(c.req.param('id'))
  await assertAsset(type, id, projectActor(c))
  return success(c, await listAssetVersions(type, id))
})

app.post('/:type/:id/versions/:taskId/apply', async (c) => {
  const type = c.req.param('type')
  if (!isAssetType(type)) return badRequest(c, '资产类型无效')
  const id = toId(c.req.param('id'))
  await assertAsset(type, id, projectActor(c), 'edit')
  const result = await applyAssetVersion(c.get('user'), type, id, toId(c.req.param('taskId')))
  if (!result) return badRequest(c, '版本任务不存在或未完成')
  return success(c, result)
})

export default app
