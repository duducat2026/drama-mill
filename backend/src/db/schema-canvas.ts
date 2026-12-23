/*
 * Drama Mill — AI 短剧生成平台
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */
import {
  mysqlTable, varchar, bigint, smallint, int, tinyint, mediumtext, primaryKey, index, uniqueIndex,
} from 'drizzle-orm/mysql-core'

export const canvasDocuments = mysqlTable('canvas_documents', {
  id: varchar('id', { length: 36 }).primaryKey(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  workspaceId: bigint('workspace_id', { mode: 'number' }),
  title: varchar('title', { length: 80 }).notNull(),
  schemaVersion: smallint('schema_version').notNull().default(1),
  revision: int('revision', { unsigned: true }).notNull().default(1),
  graphJson: mediumtext('graph_json').notNull(),
  graphHash: varchar('graph_hash', { length: 64 }).notNull(),
  isTutorial: tinyint('is_tutorial').notNull().default(0),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
  updatedAt: varchar('updated_at', { length: 64 }).notNull(),
  deletedAt: varchar('deleted_at', { length: 64 }),
}, (t) => [
  index('idx_canvas_documents_owner_updated').on(t.userId, t.workspaceId, t.deletedAt, t.updatedAt),
])

export const canvasNodeBindings = mysqlTable('canvas_node_bindings', {
  canvasId: varchar('canvas_id', { length: 36 }).notNull(),
  nodeId: varchar('node_id', { length: 64 }).notNull(),
  userId: bigint('user_id', { mode: 'number' }).notNull(),
  workspaceId: bigint('workspace_id', { mode: 'number' }),
  clientToken: varchar('client_token', { length: 128 }).notNull(),
  jobId: varchar('job_id', { length: 64 }),
  requestHash: varchar('request_hash', { length: 64 }),
  inputHash: varchar('input_hash', { length: 64 }).notNull(),
  submissionState: varchar('submission_state', { length: 16 }).notNull().default('pending'),
  errorCode: varchar('error_code', { length: 64 }),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
  updatedAt: varchar('updated_at', { length: 64 }).notNull(),
  reconciledAt: varchar('reconciled_at', { length: 64 }),
}, (t) => [
  primaryKey({ columns: [t.canvasId, t.nodeId] }),
  uniqueIndex('uk_canvas_binding_token').on(t.userId, t.workspaceId, t.clientToken),
  index('idx_canvas_binding_job').on(t.jobId),
  index('idx_canvas_binding_state').on(t.userId, t.workspaceId, t.submissionState),
])
