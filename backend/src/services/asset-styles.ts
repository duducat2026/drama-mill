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
 * U2 多造型服务：asset_styles CRUD（同一主体下多个妆造/视角版本）。
 * 造型挂在主体行或项目行均可（asset_type + asset_id 直连三表行），
 * 归属校验由路由层按主体或项目行分流完成。
 */
import { and, asc, eq, isNull } from 'drizzle-orm'
import { db, getInsertId, schema } from '../db/index.js'

const t = schema.assetStyles

export interface StyleInput {
  name?: string
  prompt?: string
  imageUrl?: string
  localPath?: string
  sortOrder?: number
}

export async function listStyles(assetType: string, assetId: number) {
  return db.select().from(t)
    .where(and(eq(t.assetType, assetType), eq(t.assetId, assetId), isNull(t.deletedAt)))
    .orderBy(asc(t.sortOrder), asc(t.id))
}

export async function createStyle(assetType: string, assetId: number, userId: number, input: StyleInput) {
  const now = new Date().toISOString()
  const res = await db.insert(t).values({
    assetType, assetId, userId,
    name: (input.name || '新造型').slice(0, 120),
    prompt: input.prompt ?? null,
    imageUrl: input.imageUrl ?? null,
    localPath: input.localPath ?? null,
    sortOrder: input.sortOrder ?? 0,
    createdAt: now, updatedAt: now,
  })
  return { id: getInsertId(res) }
}

/** 更新造型：限定归属用户（官方主体造型 userId 为 NULL 时由 admin 路由放行 userId=-1 哨兵） */
export async function updateStyle(styleId: number, assetType: string, assetId: number, input: StyleInput) {
  const [row] = await db.select().from(t).where(eq(t.id, styleId))
  if (!row || row.assetType !== assetType || row.assetId !== assetId || row.deletedAt) return null
  const now = new Date().toISOString()
  await db.update(t).set({
    ...(input.name !== undefined ? { name: input.name.slice(0, 120) } : {}),
    ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
    ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
    ...(input.localPath !== undefined ? { localPath: input.localPath } : {}),
    ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
    updatedAt: now,
  }).where(eq(t.id, styleId))
  return { updated: true }
}

export async function deleteStyle(styleId: number, assetType: string, assetId: number) {
  const [row] = await db.select().from(t).where(eq(t.id, styleId))
  if (!row || row.assetType !== assetType || row.assetId !== assetId || row.deletedAt) return null
  await db.update(t).set({ deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }).where(eq(t.id, styleId))
  return { deleted: true }
}

/** 造型设为主图：回写三表行的 image_url/local_path（引用主体时项目内即时生效） */
export async function applyStyleAsMain(styleId: number, assetType: string, assetId: number) {
  const [row] = await db.select().from(t).where(eq(t.id, styleId))
  if (!row || row.assetType !== assetType || row.assetId !== assetId || row.deletedAt) return null
  if (!row.imageUrl && !row.localPath) return null
  const table = assetType === 'character' ? schema.characters : assetType === 'scene' ? schema.scenes : schema.props
  const idCol = (table as any).id
  await db.update(table).set({
    imageUrl: row.imageUrl, localPath: row.localPath, updatedAt: new Date().toISOString(),
  } as any).where(eq(idCol, assetId))
  return { applied: true }
}
