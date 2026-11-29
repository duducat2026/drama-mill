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

/** U8 历史媒体登记：只识别分类根下的一级数字用户目录，未知路径进入隔离清单。 */
import fs from 'fs/promises'
import path from 'path'
import { createHash } from 'crypto'
import { createReadStream } from 'fs'
import type { Pool } from 'mysql2/promise'
import { categoryDir, extToContentType } from '../utils/storage-core.js'

const CATEGORIES = ['images', 'videos', 'merged', 'uploads', 'audio']
const MARKER_KEY = 'u8.media_scan.v1'
const QUARANTINE_KEY = 'u8.media_quarantine.v1'

async function* filesUnder(root: string, prefix = ''): AsyncGenerator<{ abs: string; rel: string }> {
  let entries
  try {
    entries = await fs.readdir(root, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) yield* filesUnder(path.join(root, entry.name), rel)
    else if (entry.isFile()) yield { abs: path.join(root, entry.name), rel }
  }
}

async function sha256(abs: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(abs)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

async function saveConfig(pool: Pool, key: string, value: string) {
  const now = new Date().toISOString()
  await pool.query(
    `INSERT INTO sys_config (config_key, config_value, updated_at) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE config_value = VALUES(config_value), updated_at = VALUES(updated_at)`,
    [key, value, now],
  )
}

export async function backfillMediaObjects(pool: Pool) {
  const [marker] = await pool.query('SELECT config_value FROM sys_config WHERE config_key = ?', [MARKER_KEY])
  if ((marker as unknown[]).length > 0) return { scanned: 0, quarantined: 0 }

  const [users] = await pool.query(
    `SELECT u.id, w.id AS workspace_id FROM users u
     JOIN workspaces w ON w.personal_user_id = u.id AND w.deleted_at IS NULL`,
  )
  const owners = new Map((users as { id: number; workspace_id: number }[]).map(u => [String(u.id), u.workspace_id]))
  const quarantine: string[] = []
  let scanned = 0
  const now = new Date().toISOString()

  for (const category of CATEGORIES) {
    for await (const file of filesUnder(categoryDir(category))) {
      const [userSegment, dramaSegment] = file.rel.split('/')
      const workspaceId = /^\d+$/.test(userSegment || '') ? owners.get(userSegment) : undefined
      if (!workspaceId) {
        quarantine.push(`static/${category}/${file.rel}`)
        continue
      }
      const stat = await fs.stat(file.abs)
      const relativePath = `static/${category}/${file.rel}`
      await pool.query(
        `INSERT IGNORE INTO media_objects
          (workspace_id, user_id, drama_id, path, mime_type, size_bytes, sha256, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          workspaceId, Number(userSegment), /^\d+$/.test(dramaSegment || '') ? Number(dramaSegment) : null,
          relativePath, extToContentType(path.extname(file.abs).toLowerCase()), stat.size, await sha256(file.abs), now,
        ],
      )
      scanned++
    }
  }
  await saveConfig(pool, QUARANTINE_KEY, JSON.stringify(quarantine))
  await saveConfig(pool, MARKER_KEY, JSON.stringify({ scanned, quarantined: quarantine.length, at: now }))
  return { scanned, quarantined: quarantine.length }
}
