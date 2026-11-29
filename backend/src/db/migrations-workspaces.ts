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

/** U8 幂等列迁移：所有新列先可空，回填与启用校验由后续阶段负责。 */
import type { Pool } from 'mysql2/promise'
import { ensureColumn, ensureIndex } from './migrations-columns.js'
import { backfillWorkspaceOwnership, ensurePersonalWorkspaces } from './migrations-workspace-backfill.js'
import { backfillMediaObjects } from './migrations-workspace-media.js'

const OWNED_TABLES = [
  'dramas', 'novels', 'production_batches', 'agent_sessions',
  'characters', 'scenes', 'props', 'voices', 'style_presets',
  'novel_split_templates', 'ai_service_configs', 'subtitle_translations',
  'sys_task', 'usage_records', 'audit_logs', 'open_jobs', 'api_keys',
]

export async function ensureWorkspaceSchemaColumns(pool: Pool) {
  await ensureColumn(pool, 'dramas', 'workspace_id', 'workspace_id INT')
  await ensureColumn(pool, 'dramas', 'access_version', 'access_version INT NOT NULL DEFAULT 1')
  for (const table of OWNED_TABLES) {
    if (table === 'dramas') continue
    await ensureColumn(pool, table, 'workspace_id', 'workspace_id INT')
  }
  for (const table of OWNED_TABLES) {
    await ensureIndex(pool, table, `idx_${table}_workspace`, 'workspace_id')
  }
  await ensureIndex(pool, 'dramas', 'idx_dramas_workspace_deleted', 'workspace_id, deleted_at')
  await ensureIndex(pool, 'novels', 'idx_novels_workspace_deleted', 'workspace_id, deleted_at')
  await ensureIndex(pool, 'agent_sessions', 'idx_agent_sessions_workspace_updated', 'workspace_id, updated_at')
  await ensureIndex(pool, 'sys_task', 'idx_sys_task_workspace_status', 'workspace_id, status, updated_at')
  await ensureIndex(pool, 'usage_records', 'idx_usage_records_workspace_created', 'workspace_id, created_at')
  await ensureIndex(pool, 'audit_logs', 'idx_audit_logs_workspace_created', 'workspace_id, created_at')
  await ensureIndex(pool, 'subtitle_translations', 'idx_subtitle_translation_workspace', 'workspace_id, episode_id')
  await ensureIndex(pool, 'open_jobs', 'idx_open_jobs_workspace_created', 'workspace_id, created_at')
  await ensureIndex(pool, 'api_keys', 'idx_api_keys_workspace', 'workspace_id, revoked_at')
}

async function scalar(pool: Pool, sql: string): Promise<number> {
  const [rows] = await pool.query(sql)
  const row = (rows as { count?: number }[])[0]
  return Number(row?.count ?? 0)
}

export async function validateWorkspaceMigration(pool: Pool) {
  const required = ['dramas', 'novels', 'production_batches', 'agent_sessions', 'subtitle_translations', 'sys_task', 'usage_records', 'open_jobs', 'api_keys']
  const nullCounts: Record<string, number> = {}
  for (const table of required) nullCounts[table] = await scalar(pool, `SELECT COUNT(*) AS count FROM \`${table}\` WHERE workspace_id IS NULL`)
  const report = {
    users: await scalar(pool, 'SELECT COUNT(*) AS count FROM users'),
    personal_workspaces: await scalar(pool, "SELECT COUNT(*) AS count FROM workspaces WHERE type = 'personal' AND deleted_at IS NULL"),
    null_counts: nullCounts,
    unknown_workspace_refs: await scalar(pool, `SELECT COUNT(*) AS count FROM dramas d LEFT JOIN workspaces w ON w.id = d.workspace_id WHERE d.workspace_id IS NOT NULL AND w.id IS NULL`),
    cross_workspace_grants: await scalar(pool, `SELECT COUNT(*) AS count FROM project_grants g JOIN dramas d ON d.id = g.drama_id WHERE g.workspace_id <> d.workspace_id OR d.workspace_id IS NULL`),
    inactive_owners: await scalar(pool, `SELECT COUNT(*) AS count FROM workspaces w WHERE w.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM workspace_memberships m WHERE m.workspace_id = w.id AND m.user_id = w.owner_user_id AND m.role = 'owner' AND m.status = 'active')`),
  }
  report.unknown_workspace_refs += await scalar(pool, `SELECT COUNT(*) AS count FROM workspace_memberships m LEFT JOIN workspaces w ON w.id = m.workspace_id WHERE w.id IS NULL`)
  report.unknown_workspace_refs += await scalar(pool, `SELECT COUNT(*) AS count FROM media_objects m LEFT JOIN workspaces w ON w.id = m.workspace_id WHERE w.id IS NULL`)
  const healthy = report.users === report.personal_workspaces
    && Object.values(report.null_counts).every(n => n === 0)
    && report.unknown_workspace_refs === 0
    && report.cross_workspace_grants === 0
    && report.inactive_owners === 0
  const now = new Date().toISOString()
  await pool.query(
    `INSERT INTO sys_config (config_key, config_value, updated_at) VALUES ('u8.migration_status', ?, ?)
     ON DUPLICATE KEY UPDATE config_value = VALUES(config_value), updated_at = VALUES(updated_at)`,
    [JSON.stringify({ ...report, healthy, at: now }), now],
  )
  if (!healthy && /^(1|true|yes|on)$/i.test(process.env.WORKSPACES_ENABLED || '')) {
    throw new Error(`U8 工作室迁移校验未通过：${JSON.stringify(report)}`)
  }
  return { ...report, healthy }
}

export async function runWorkspaceMigration(pool: Pool) {
  await ensurePersonalWorkspaces(pool)
  await backfillWorkspaceOwnership(pool)
  const media = await backfillMediaObjects(pool)
  const validation = await validateWorkspaceMigration(pool)
  return { media, validation }
}
