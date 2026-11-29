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

/** 任务与用量的工作室归属解析：项目优先继承，无项目任务归操作者个人工作室。 */
import { eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { workspacesEnabled, type WorkspaceKind } from '../utils/workspace-scope.js'

export interface WorkspaceAttribution {
  workspaceId: number | null
  workspaceType: WorkspaceKind | null
}

export interface WorkspaceAttributionInput {
  workspaceId?: number | null
  dramaId?: number | null
  userId?: number | null
}

async function workspaceById(workspaceId: number): Promise<WorkspaceAttribution> {
  const [row] = await db.select({ id: schema.workspaces.id, type: schema.workspaces.type })
    .from(schema.workspaces).where(eq(schema.workspaces.id, workspaceId)).limit(1)
  return {
    workspaceId: row?.id ?? null,
    workspaceType: row?.type === 'personal' ? 'personal' : row?.type === 'team' ? 'team' : null,
  }
}

async function personalWorkspace(userId?: number | null): Promise<WorkspaceAttribution> {
  if (!userId) return { workspaceId: null, workspaceType: null }
  const [row] = await db.select({ id: schema.workspaces.id, type: schema.workspaces.type })
    .from(schema.workspaces).where(eq(schema.workspaces.personalUserId, userId)).limit(1)
  return {
    workspaceId: row?.id ?? null,
    workspaceType: row?.type === 'personal' ? 'personal' : row?.type === 'team' ? 'team' : null,
  }
}

async function dramaWorkspace(dramaId: number): Promise<WorkspaceAttribution> {
  const [row] = await db.select({ workspaceId: schema.dramas.workspaceId, userId: schema.dramas.userId })
    .from(schema.dramas).where(eq(schema.dramas.id, dramaId)).limit(1)
  if (!row) return { workspaceId: null, workspaceType: null }
  if (row.workspaceId) return workspaceById(row.workspaceId)
  return personalWorkspace(row.userId)
}

/** 显式工作室与项目归属冲突时拒绝写入，防止跨工作室任务落库。 */
export async function resolveWorkspaceAttribution(input: WorkspaceAttributionInput): Promise<WorkspaceAttribution> {
  if (!workspacesEnabled()) return { workspaceId: null, workspaceType: null }
  const fromDrama = input.dramaId ? await dramaWorkspace(input.dramaId) : null
  if (input.workspaceId) {
    const explicit = await workspaceById(input.workspaceId)
    if (fromDrama?.workspaceId && fromDrama.workspaceId !== input.workspaceId) {
      throw new Error('项目与工作室不匹配')
    }
    return explicit.workspaceId ? explicit : fromDrama || { workspaceId: null, workspaceType: null }
  }
  if (fromDrama?.workspaceId) return fromDrama
  return personalWorkspace(input.userId)
}

/** 团队账目使用平台目录价；个人工作室保留用户价格优先级。 */
export function pricingUserId(attribution: WorkspaceAttribution, userId?: number | null): number | null {
  return attribution.workspaceType === 'team' ? null : userId ?? null
}
