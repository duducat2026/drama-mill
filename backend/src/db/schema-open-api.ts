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
 * Drizzle schema — U7 开放 API：Key、异步作业、产物与回调 outbox。
 */
import {
  mysqlTable, int, bigint, varchar, text, primaryKey, uniqueIndex, index,
} from 'drizzle-orm/mysql-core'

export const apiKeys = mysqlTable('api_keys', {
  id: int('id').primaryKey().autoincrement(),
  userId: int('user_id').notNull(),
  workspaceId: int('workspace_id'),
  name: varchar('name', { length: 128 }).notNull(),
  keyPrefix: varchar('key_prefix', { length: 32 }).notNull(),
  keyHash: varchar('key_hash', { length: 64 }).notNull(),
  callbackSecretCiphertext: text('callback_secret_ciphertext').notNull(),
  scopesJson: text('scopes_json').notNull(),
  rateLimitPerMinute: int('rate_limit_per_minute').notNull().default(60),
  maxActiveJobs: int('max_active_jobs').notNull().default(5),
  expiresAt: varchar('expires_at', { length: 64 }),
  revokedAt: varchar('revoked_at', { length: 64 }),
  lastUsedAt: varchar('last_used_at', { length: 64 }),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
}, (t) => [
  uniqueIndex('uk_api_keys_key_hash').on(t.keyHash),
  index('idx_api_keys_user_id').on(t.userId),
])

export const apiKeyRateWindows = mysqlTable('api_key_rate_windows', {
  apiKeyId: int('api_key_id').notNull(),
  windowStart: varchar('window_start', { length: 64 }).notNull(),
  requestCount: int('request_count').notNull().default(0),
}, (t) => [
  primaryKey({ columns: [t.apiKeyId, t.windowStart] }),
])

export const openJobs = mysqlTable('open_jobs', {
  id: int('id').primaryKey().autoincrement(),
  jobId: varchar('job_id', { length: 64 }).notNull(),
  userId: int('user_id').notNull(),
  workspaceId: int('workspace_id'),
  apiKeyId: int('api_key_id'),
  source: varchar('source', { length: 16 }).notNull(),
  kind: varchar('kind', { length: 16 }).notNull(),
  status: varchar('status', { length: 16 }).notNull().default('queued'),
  clientToken: varchar('client_token', { length: 128 }).notNull(),
  requestHash: varchar('request_hash', { length: 64 }).notNull(),
  requestJson: text('request_json').notNull(),
  userDataJson: text('user_data_json'),
  notifyAddress: text('notify_address'),
  taskId: int('task_id'),
  provider: varchar('provider', { length: 64 }),
  model: text('model'),
  errorCode: varchar('error_code', { length: 64 }),
  errorMessage: text('error_message'),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
  updatedAt: varchar('updated_at', { length: 64 }).notNull(),
  completedAt: varchar('completed_at', { length: 64 }),
}, (t) => [
  uniqueIndex('uk_open_jobs_job_id').on(t.jobId),
  uniqueIndex('uk_open_jobs_key_token').on(t.apiKeyId, t.clientToken),
  index('idx_open_jobs_user_created').on(t.userId, t.createdAt),
  index('idx_open_jobs_user_token').on(t.userId, t.source, t.clientToken),
  index('idx_open_jobs_key_status').on(t.apiKeyId, t.status),
  index('idx_open_jobs_task_id').on(t.taskId),
  index('idx_open_jobs_status_updated').on(t.status, t.updatedAt),
])

export const openOutputs = mysqlTable('open_outputs', {
  id: int('id').primaryKey().autoincrement(),
  jobId: int('job_id').notNull(),
  outputId: varchar('output_id', { length: 64 }).notNull(),
  userId: int('user_id').notNull(),
  kind: varchar('kind', { length: 16 }).notNull(),
  mimeType: varchar('mime_type', { length: 128 }).notNull(),
  sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
  sha256: varchar('sha256', { length: 64 }).notNull(),
  localPath: text('local_path').notNull(),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
}, (t) => [
  uniqueIndex('uk_open_outputs_output_id').on(t.outputId),
  index('idx_open_outputs_job_id').on(t.jobId),
  index('idx_open_outputs_user_created').on(t.userId, t.createdAt),
])

export const openJobEvents = mysqlTable('open_job_events', {
  id: int('id').primaryKey().autoincrement(),
  eventId: varchar('event_id', { length: 64 }).notNull(),
  jobId: int('job_id').notNull(),
  eventType: varchar('event_type', { length: 32 }).notNull(),
  payloadJson: text('payload_json').notNull(),
  status: varchar('status', { length: 16 }).notNull().default('pending'),
  attemptCount: int('attempt_count').notNull().default(0),
  nextAttemptAt: varchar('next_attempt_at', { length: 64 }),
  deliveredAt: varchar('delivered_at', { length: 64 }),
  lastError: text('last_error'),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
}, (t) => [
  uniqueIndex('uk_open_job_events_job_type').on(t.jobId, t.eventType),
  index('idx_open_job_events_due').on(t.status, t.nextAttemptAt),
])
