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

/** U8 个人工作室创建与确定性归属回填。 */
import type { Pool } from 'mysql2/promise'

export async function ensurePersonalWorkspaces(pool: Pool) {
  const [users] = await pool.query('SELECT id, username, nickname, storage_quota_bytes FROM users ORDER BY id')
  for (const user of users as { id: number; username: string; nickname: string | null; storage_quota_bytes: number | null }[]) {
    const name = `${user.nickname || user.username}的工作室`.slice(0, 128)
    await pool.query(
      `INSERT INTO workspaces (type, name, owner_user_id, personal_user_id, status, storage_quota_bytes, created_at, updated_at)
       SELECT 'personal', ?, ?, ?, 'active', ?, ?, ?
       FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM workspaces WHERE personal_user_id = ?)`,
      [name, user.id, user.id, user.storage_quota_bytes, new Date().toISOString(), new Date().toISOString(), user.id],
    )
    await pool.query(
      `INSERT INTO workspace_memberships (workspace_id, user_id, role, status, version, created_at, updated_at)
       SELECT w.id, ?, 'owner', 'active', 1, ?, ?
       FROM workspaces w WHERE w.personal_user_id = ?
       ON DUPLICATE KEY UPDATE role = 'owner', status = 'active', updated_at = VALUES(updated_at)`,
      [user.id, new Date().toISOString(), new Date().toISOString(), user.id],
    )
  }
}

async function inheritFromDrama(pool: Pool, table: string) {
  await pool.query(
    `UPDATE \`${table}\` t JOIN dramas d ON t.drama_id = d.id
     SET t.workspace_id = d.workspace_id
     WHERE t.workspace_id IS NULL AND d.workspace_id IS NOT NULL`,
  )
}

async function inheritFromUser(pool: Pool, table: string, officialGuard = '') {
  await pool.query(
    `UPDATE \`${table}\` t JOIN users u ON t.user_id = u.id
     JOIN workspaces w ON w.personal_user_id = u.id AND w.deleted_at IS NULL
     SET t.workspace_id = w.id
     WHERE t.workspace_id IS NULL ${officialGuard}`,
  )
}

/** 根表优先继承项目；无项目记录按操作者个人工作室回填；官方/未知行保持 NULL。 */
export async function backfillWorkspaceOwnership(pool: Pool) {
  await inheritFromUser(pool, 'dramas')
  await pool.query('UPDATE dramas SET access_version = 1 WHERE access_version IS NULL')

  for (const table of ['novels', 'subtitle_translations', 'sys_task', 'usage_records']) {
    await inheritFromDrama(pool, table)
    await inheritFromUser(pool, table)
  }
  for (const table of ['production_batches', 'agent_sessions', 'audit_logs', 'open_jobs', 'api_keys', 'ai_service_configs']) {
    await inheritFromUser(pool, table)
  }
  for (const table of ['characters', 'scenes', 'props']) {
    await inheritFromDrama(pool, table)
    await inheritFromUser(pool, table, "AND t.origin <> 'official'")
  }
  await inheritFromUser(pool, 'voices', "AND t.origin <> 'official'")
  await inheritFromUser(pool, 'style_presets', 'AND t.user_id IS NOT NULL')
  await inheritFromUser(pool, 'novel_split_templates', 'AND t.user_id IS NOT NULL')
}
