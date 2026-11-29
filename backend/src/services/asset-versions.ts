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
 * U2 资产历史版本服务 — 零新表：sys_task（type='image' status='completed'）
 * 即版本库；「设为当前」回写三表 image_url/local_path（角色另回写 seed_value）。
 */
import { desc, eq, and } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import type { AssetType } from './subject-assets.js'

const taskColOf = (type: AssetType) =>
  type === 'character' ? schema.sysTask.characterId : type === 'scene' ? schema.sysTask.sceneId : schema.sysTask.propId

export async function listAssetVersions(type: AssetType, assetId: number, limit = 50) {
  const col = taskColOf(type)
  const rows = await db
    .select({
      id: schema.sysTask.id,
      resultUrl: schema.sysTask.resultUrl,
      localPath: schema.sysTask.localPath,
      params: schema.sysTask.params,
      createdAt: schema.sysTask.createdAt,
    })
    .from(schema.sysTask)
    .where(and(eq(schema.sysTask.type, 'image'), eq(schema.sysTask.status, 'completed'), eq(col, assetId)))
    .orderBy(desc(schema.sysTask.createdAt), desc(schema.sysTask.id))
    .limit(limit)
  return rows.map((r) => {
    let frameType = ''
    let model = ''
    let seed: string | null = null
    try {
      const p = r.params ? JSON.parse(r.params) : {}
      frameType = p.frameType || ''
      model = p.model || ''
      seed = p.seed != null ? String(p.seed) : null
    } catch { /* 参数快照损坏不影响版本列表展示 */ }
    return {
      task_id: r.id, result_url: r.resultUrl, local_path: r.localPath,
      frame_type: frameType, model, seed, created_at: r.createdAt,
    }
  })
}

/** 设为当前版本：任务须属于该资产且已完成；回写主图指针（不搬移文件） */
export async function applyAssetVersion(user: { id: number }, type: AssetType, assetId: number, taskId: number) {
  const col = taskColOf(type)
  const [task] = await db.select().from(schema.sysTask)
    .where(and(eq(schema.sysTask.id, taskId), eq(schema.sysTask.type, 'image'), eq(schema.sysTask.status, 'completed'), eq(col, assetId)))
  if (!task || !task.resultUrl) return null
  const table = type === 'character' ? schema.characters : type === 'scene' ? schema.scenes : schema.props
  const now = new Date().toISOString()
  if (type === 'character') {
    let seed: string | null = null
    try { seed = task.params ? String(JSON.parse(task.params).seed ?? '') || null : null } catch { /* ignore */ }
    await db.update(schema.characters)
      .set({ imageUrl: task.resultUrl, localPath: task.localPath, seedValue: seed, updatedAt: now })
      .where(eq(schema.characters.id, assetId))
  } else {
    await db.update(table).set({ imageUrl: task.resultUrl, localPath: task.localPath, updatedAt: now } as any)
      .where(eq((table as any).id, assetId))
  }
  return { applied: true, task_id: taskId }
}
