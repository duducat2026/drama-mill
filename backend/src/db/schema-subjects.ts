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
 * Drizzle schema — U2 三层主体资产库：props（自 schema-config 迁入并加列）、
 * asset_styles 多造型、drama_asset_refs 项目引用（引用不复制）。
 */
import { mysqlTable, text, int, boolean, varchar, uniqueIndex, index } from 'drizzle-orm/mysql-core'

export const props = mysqlTable('props', {
  id: int('id').primaryKey().autoincrement(),
  dramaId: int('drama_id'),
  name: text('name').notNull(),
  type: text('type'),
  description: text('description'),
  prompt: text('prompt'),
  finalPrompt: text('final_prompt'),
  imageUrl: text('image_url'),
  referenceImages: text('reference_images'),
  localPath: text('local_path'),
  // U2 三层主体加列（同 characters 口径）
  userId: int('user_id'),
  workspaceId: int('workspace_id'),
  isPublic: boolean('is_public').default(false),
  origin: varchar('origin', { length: 16 }).notNull().default('created'), // created|imported|official
  officialKey: varchar('official_key', { length: 64 }),
  folder: varchar('folder', { length: 64 }),
  voiceId: varchar('voice_id', { length: 64 }),
  biography: text('biography'),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
  updatedAt: varchar('updated_at', { length: 64 }).notNull(),
  deletedAt: varchar('deleted_at', { length: 64 }),
})

// 多造型：同一主体下多个妆造/视角版本（角色多妆造、场景多视角图挂这里）
export const assetStyles = mysqlTable('asset_styles', {
  id: int('id').primaryKey().autoincrement(),
  assetType: varchar('asset_type', { length: 16 }).notNull(), // character|scene|prop
  assetId: int('asset_id').notNull(),
  name: varchar('name', { length: 120 }).notNull(),
  prompt: text('prompt'),
  imageUrl: text('image_url'),
  localPath: text('local_path'),
  sortOrder: int('sort_order').default(0),
  userId: int('user_id'),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
  updatedAt: varchar('updated_at', { length: 64 }).notNull(),
  deletedAt: varchar('deleted_at', { length: 64 }),
}, (t) => [
  index('idx_asset_styles_asset').on(t.assetType, t.assetId, t.deletedAt),
])

// 项目引用主体：官方/用户主体进入项目只建引用行，不复制图像大字段
export const dramaAssetRefs = mysqlTable('drama_asset_refs', {
  id: int('id').primaryKey().autoincrement(),
  dramaId: int('drama_id').notNull(),
  assetType: varchar('asset_type', { length: 16 }).notNull(),
  assetId: int('asset_id').notNull(), // 指向三表主体行（drama_id IS NULL 层）
  origin: varchar('origin', { length: 16 }).notNull(), // official|user
  createdAt: varchar('created_at', { length: 64 }).notNull(),
}, (t) => [
  uniqueIndex('uk_drama_asset').on(t.dramaId, t.assetType, t.assetId),
])
