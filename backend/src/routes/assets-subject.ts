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
 * U2 三层主体资产库 — 主体管理子路由（挂 /api/v1/assets；鉴权由 api 全局 authMiddleware 承担）：
 * 三层列表、存为主体、引入项目、文件夹、回收站恢复/彻底删除、主体更新/软删。
 */
import { Hono } from 'hono'
import { eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { badRequest, success } from '../utils/response.js'
import {
  getSubjectForActor, importToDrama, isAssetType, listAssetLibrary, listSubjectFolders,
  purgeSubject, restoreSubject, saveAsSubject, softDeleteSubject,
} from '../services/subject-assets.js'
import { projectActor } from '../utils/workspace-scope.js'

const app = new Hono()

const toId = (v: string | undefined) => parseInt(v || '', 10) || 0
const asInt = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : undefined }

// 三层聚合列表（scope=subject|official|project|all）
app.get('/library', async (c) => {
  const q = c.req.query()
  const result = await listAssetLibrary(projectActor(c), {
    scope: q.scope, type: q.type, folder: q.folder, q: q.q,
    trash: q.trash === '1' || q.trash === 'true',
    dramaId: asInt(q.drama_id),
    page: Math.max(1, asInt(q.page) || 1),
    pageSize: Math.min(100, Math.max(1, asInt(q.page_size) || 24)),
  })
  return success(c, result)
})

app.get('/folders', async (c) => success(c, { folders: await listSubjectFolders(projectActor(c)) }))

// 存为主体：{type, asset_id(项目行)} → 复制主体行
app.post('/subjects', async (c) => {
  const body = await c.req.json().catch(() => ({} as Record<string, unknown>))
  const type = body.asset_type ?? body.type
  if (!isAssetType(type)) return badRequest(c, '资产类型无效')
  const assetId = asInt(body.asset_id)
  if (!assetId) return badRequest(c, '缺少资产 ID')
  const result = await saveAsSubject(projectActor(c), type, assetId)
  return success(c, result)
})

// 引入项目：{drama_id, type, asset_id(主体行)} → 引用行 upsert，不复制文件
app.post('/import', async (c) => {
  const body = await c.req.json().catch(() => ({} as Record<string, unknown>))
  const dramaId = asInt(body.drama_id)
  const type = body.asset_type ?? body.type
  const assetId = asInt(body.asset_id)
  if (!dramaId || !isAssetType(type) || !assetId) return badRequest(c, '参数不完整')
  const result = await importToDrama(projectActor(c), dramaId, type, assetId)
  return success(c, result)
})

// 主体更新（重命名/文件夹/小传等轻编辑）
app.put('/subjects/:type/:id', async (c) => {
  const type = c.req.param('type')
  if (!isAssetType(type)) return badRequest(c, '资产类型无效')
  const row = await getSubjectForActor(type, toId(c.req.param('id')), projectActor(c), 'edit')
  const body = await c.req.json().catch(() => ({} as Record<string, unknown>))
  const table = type === 'character' ? schema.characters : type === 'scene' ? schema.scenes : schema.props
  const nameCol = type === 'scene' ? 'location' : 'name'
  const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() }
  if (typeof body[nameCol] === 'string' && body[nameCol]) patch[nameCol] = String(body[nameCol]).slice(0, 200)
  if (typeof body.folder === 'string') patch.folder = body.folder.slice(0, 64)
  if (typeof body.biography === 'string' && type === 'character') patch.biography = body.biography
  if (Object.keys(patch).length <= 1) return badRequest(c, '无可更新字段')
  await db.update(table).set(patch as any).where(eq(table.id, row.id))
  return success(c, { updated: true })
})

app.post('/:type/:id/restore', async (c) => {
  const type = c.req.param('type')
  if (!isAssetType(type)) return badRequest(c, '资产类型无效')
  return success(c, await restoreSubject(projectActor(c), type, toId(c.req.param('id'))))
})

// 软删进回收站
app.delete('/:type/:id', async (c) => {
  const type = c.req.param('type')
  if (!isAssetType(type)) return badRequest(c, '资产类型无效')
  return success(c, await softDeleteSubject(projectActor(c), type, toId(c.req.param('id'))))
})

// 彻底删除（仅限回收站中当前工作室管理者或主体创建者可管理的主体）
app.delete('/:type/:id/purge', async (c) => {
  const type = c.req.param('type')
  if (!isAssetType(type)) return badRequest(c, '资产类型无效')
  return success(c, await purgeSubject(projectActor(c), type, toId(c.req.param('id'))))
})

export default app
