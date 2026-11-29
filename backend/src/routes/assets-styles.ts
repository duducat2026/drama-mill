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
 * U2 多造型子路由（挂 /api/v1/assets）：主体行与项目行均可挂造型，
 * 归属分流——主体行走工作室主体鉴权，项目行走项目能力鉴权（404 纪律一致）。
 */
import { Hono } from 'hono'
import { eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { badRequest, created, success } from '../utils/response.js'
import { getSubjectForActor, isAssetType, type AssetType } from '../services/subject-assets.js'
import { getProjectAssetForActor } from '../services/project-access.js'
import { projectActor, type ProjectActor } from '../utils/workspace-scope.js'
import { applyStyleAsMain, createStyle, deleteStyle, listStyles, updateStyle } from '../services/asset-styles.js'

const app = new Hono()

const toId = (v: string | undefined) => parseInt(v || '', 10) || 0

/** 归属分流校验：主体行走工作室主体鉴权，项目行走项目能力鉴权；两路各自 404 */
async function resolveAsset(type: AssetType, id: number, actor: ProjectActor, capability: 'view' | 'edit' = 'view') {
  const table = type === 'character' ? schema.characters : type === 'scene' ? schema.scenes : schema.props
  const [row] = await db.select().from(table).where(eq(table.id, id))
  if (!row || row.dramaId == null) return getSubjectForActor(type, id, actor, capability)
  return getProjectAssetForActor(type, id, actor, capability)
}

app.get('/:type/:id/styles', async (c) => {
  const type = c.req.param('type')
  if (!isAssetType(type)) return badRequest(c, '资产类型无效')
  await resolveAsset(type, toId(c.req.param('id')), projectActor(c))
  return success(c, await listStyles(type, toId(c.req.param('id'))))
})

app.post('/:type/:id/styles', async (c) => {
  const type = c.req.param('type')
  if (!isAssetType(type)) return badRequest(c, '资产类型无效')
  const id = toId(c.req.param('id'))
  const row = await resolveAsset(type, id, projectActor(c), 'edit')
  const body = await c.req.json().catch(() => ({} as Record<string, unknown>))
  const result = await createStyle(type, id, row.userId ?? c.get('user').id, {
    name: typeof body.name === 'string' ? body.name : undefined,
    prompt: typeof body.prompt === 'string' ? body.prompt : undefined,
    imageUrl: typeof body.image_url === 'string' ? body.image_url : undefined,
    localPath: typeof body.local_path === 'string' ? body.local_path : undefined,
    sortOrder: typeof body.sort_order === 'number' ? body.sort_order : undefined,
  })
  return created(c, result)
})

app.put('/:type/:id/styles/:styleId', async (c) => {
  const type = c.req.param('type')
  if (!isAssetType(type)) return badRequest(c, '资产类型无效')
  const id = toId(c.req.param('id'))
  await resolveAsset(type, id, projectActor(c), 'edit')
  const body = await c.req.json().catch(() => ({} as Record<string, unknown>))
  const result = await updateStyle(toId(c.req.param('styleId')), type, id, {
    name: typeof body.name === 'string' ? body.name : undefined,
    prompt: typeof body.prompt === 'string' ? body.prompt : undefined,
    imageUrl: typeof body.image_url === 'string' ? body.image_url : undefined,
    localPath: typeof body.local_path === 'string' ? body.local_path : undefined,
    sortOrder: typeof body.sort_order === 'number' ? body.sort_order : undefined,
  })
  if (!result) return badRequest(c, '造型不存在')
  return success(c, result)
})

app.delete('/:type/:id/styles/:styleId', async (c) => {
  const type = c.req.param('type')
  if (!isAssetType(type)) return badRequest(c, '资产类型无效')
  const id = toId(c.req.param('id'))
  await resolveAsset(type, id, projectActor(c), 'edit')
  const result = await deleteStyle(toId(c.req.param('styleId')), type, id)
  if (!result) return badRequest(c, '造型不存在')
  return success(c, result)
})

// 造型设为主图（回写三表 image_url/local_path）
app.post('/:type/:id/styles/:styleId/apply', async (c) => {
  const type = c.req.param('type')
  if (!isAssetType(type)) return badRequest(c, '资产类型无效')
  const id = toId(c.req.param('id'))
  await resolveAsset(type, id, projectActor(c), 'edit')
  const result = await applyStyleAsMain(toId(c.req.param('styleId')), type, id)
  if (!result) return badRequest(c, '造型不存在或无图')
  return success(c, result)
})

export default app
