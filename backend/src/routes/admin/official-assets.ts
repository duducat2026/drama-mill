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
 * U2 官方主体管理（admin 区，adminGuard 由 admin/index.ts 全局挂载）：
 * 列表/新建/编辑/下架强制官方归属——user_id IS NULL 且 drama_id IS NULL 且 origin='official'；
 * 新建自动生成 official_key（幂等种子键，创建后只读）。
 */
import { Hono } from 'hono'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { db, getInsertId, schema } from '../../db/index.js'
import { badRequest, created, success } from '../../utils/response.js'
import { isAssetType } from '../../services/subject-assets.js'

const app = new Hono()

const toId = (v: string | undefined) => parseInt(v || '', 10) || 0

function tableOf(type: string) {
  return type === 'character' ? schema.characters : type === 'scene' ? schema.scenes : schema.props
}

/** 官方行定位：非官方形态一律 404（防止 admin 误改用户/项目行） */
async function findOfficial(type: string, id: number) {
  const table = tableOf(type)
  const [row] = await db.select().from(table)
    .where(and(eq(table.id, id), isNull(table.dramaId), isNull(table.userId), eq(table.origin, 'official')))
  return row || null
}

app.get('/official-assets', async (c) => {
  const type = c.req.query('type')
  const kw = (c.req.query('q') || '').trim().slice(0, 60)
  const page = Math.max(1, toId(c.req.query('page')) || 1)
  const pageSize = Math.min(100, Math.max(1, toId(c.req.query('page_size')) || 24))
  const types = isAssetType(type) ? [type] : ['character', 'scene', 'prop']
  const rows: any[] = []
  for (const t of types) {
    const table = tableOf(t)
    const part = await db.select().from(table)
      .where(and(isNull(table.dramaId), isNull(table.userId), eq(table.origin, 'official'), isNull(table.deletedAt)))
      .orderBy(desc(table.id)).limit(pageSize)
    rows.push(...part.map((r) => ({ ...r, asset_type: t })))
  }
  const hit = kw ? rows.filter((r) => String(r.name || r.location || '').includes(kw)) : rows
  hit.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
  return success(c, {
    total: hit.length,
    page,
    page_size: pageSize,
    items: hit.slice((page - 1) * pageSize, page * pageSize).map((r) => ({
      id: r.id, asset_type: r.asset_type, name: r.name || r.location, official_key: r.officialKey,
      folder: r.folder, image_url: r.imageUrl, origin: r.origin, created_at: r.createdAt,
    })),
  })
})

app.post('/official-assets', async (c) => {
  const body = await c.req.json().catch(() => ({} as Record<string, unknown>))
  const type = body.asset_type ?? body.type
  if (!isAssetType(type)) return badRequest(c, '资产类型无效')
  const name = String(body.name || body.location || '').trim().slice(0, 120)
  if (!name) return badRequest(c, '名称必填')
  const key = String(body.official_key || `off-${type}-${Date.now().toString(36)}`).trim().slice(0, 64)
  const now = new Date().toISOString()
  const table = tableOf(type)
  const base: Record<string, unknown> = {
    dramaId: null, userId: null, origin: 'official', officialKey: key,
    folder: typeof body.folder === 'string' ? body.folder.slice(0, 64) : null,
    createdAt: now, updatedAt: now,
  }
  if (type === 'scene') Object.assign(base, { location: name, time: String(body.time || '日'), prompt: String(body.prompt || name) })
  else Object.assign(base, { name, description: body.description ?? null, prompt: body.prompt ?? null })
  if (type === 'character') Object.assign(base, { role: body.role ?? null, appearance: body.appearance ?? null, styling: body.styling ?? null, personality: body.personality ?? null, biography: body.biography ?? null })
  if (type === 'prop') Object.assign(base, { type: body.prop_type ?? null })
  const res = await db.insert(table).values(base as any)
  return created(c, { id: getInsertId(res), official_key: key })
})

app.put('/official-assets/:type/:id', async (c) => {
  const type = c.req.param('type')
  if (!isAssetType(type)) return badRequest(c, '资产类型无效')
  const row = await findOfficial(type, toId(c.req.param('id')))
  if (!row) return badRequest(c, '官方主体不存在')
  const body = await c.req.json().catch(() => ({} as Record<string, unknown>))
  const table = tableOf(type)
  const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() }
  for (const k of ['name', 'location', 'description', 'appearance', 'styling', 'personality', 'biography', 'prompt', 'folder', 'imageUrl', 'localPath']) {
    const raw = body[k] ?? body[k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`)]
    if (typeof raw === 'string') patch[k] = raw
  }
  if (Object.keys(patch).length <= 1) return badRequest(c, '无可更新字段')
  await db.update(table).set(patch as any).where(eq(table.id, row.id))
  return success(c, { updated: true })
})

// 下架 = 软删进回收站（官方行仅 admin 可删；引用行保留，列表端自然过滤）
app.delete('/official-assets/:type/:id', async (c) => {
  const type = c.req.param('type')
  if (!isAssetType(type)) return badRequest(c, '资产类型无效')
  const row = await findOfficial(type, toId(c.req.param('id')))
  if (!row) return badRequest(c, '官方主体不存在')
  const table = tableOf(type)
  const now = new Date().toISOString()
  await db.update(table).set({ deletedAt: now, updatedAt: now } as any).where(eq(table.id, row.id))
  return success(c, { removed: true })
})

export default app
