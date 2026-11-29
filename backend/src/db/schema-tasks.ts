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
 * Drizzle schema — 生成任务与用量明细。
 * 从 schema-config.ts 抽出，避免平台配置表继续扩张。
 */
import { mysqlTable, int, double, boolean, varchar, text, bigint } from 'drizzle-orm/mysql-core'

export const sysTask = mysqlTable('sys_task', {
  id: int('id').primaryKey().autoincrement(),
  type: varchar('type', { length: 16 }).notNull(),
  storyboardId: int('storyboard_id'),
  dramaId: int('drama_id'),
  episodeId: int('episode_id'),
  sceneId: int('scene_id'),
  characterId: int('character_id'),
  propId: int('prop_id'),
  provider: varchar('provider', { length: 64 }),
  prompt: text('prompt'),
  model: text('model'),
  params: text('params'),
  taskId: text('task_id'),
  resultUrl: text('result_url'),
  localPath: text('local_path'),
  status: varchar('status', { length: 64 }).default('processing'),
  errorMsg: text('error_msg'),
  retryCount: int('retry_count').default(0),
  userId: int('user_id'),
  workspaceId: int('workspace_id'),
  // U7：open=API Key 作业，playground=登录用户内部作业；NULL 保持旧任务语义
  source: varchar('source', { length: 16 }),
  openJobId: bigint('open_job_id', { mode: 'number' }),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
  updatedAt: varchar('updated_at', { length: 64 }).notNull(),
  completedAt: varchar('completed_at', { length: 64 }),
})

export const usageRecords = mysqlTable('usage_records', {
  id: int('id').primaryKey().autoincrement(),
  userId: int('user_id'),
  workspaceId: int('workspace_id'),
  dramaId: int('drama_id'),
  episodeId: int('episode_id'),
  configId: int('config_id'),
  serviceType: varchar('service_type', { length: 16 }).notNull(),
  provider: varchar('provider', { length: 64 }),
  model: varchar('model', { length: 128 }),
  inputTokens: int('input_tokens'),
  outputTokens: int('output_tokens'),
  imageCount: int('image_count'),
  videoSeconds: double('video_seconds'),
  charCount: int('char_count'),
  cost: double('cost').default(0),
  priceMissing: boolean('price_missing').default(false),
  detail: text('detail'),
  openJobId: bigint('open_job_id', { mode: 'number' }),
  apiKeyId: int('api_key_id'),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
})
