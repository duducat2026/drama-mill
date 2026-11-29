/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** U8 工作室存储：active 媒体登记为唯一用量，workspace 行锁原子预留。 */
import { and, eq, isNull, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { defaultQuotaBytes, quotaOf } from './storage-quota.js'
import {
  resolveWorkspaceAttribution, type WorkspaceAttribution, type WorkspaceAttributionInput,
} from './workspace-attribution.js'
import { workspacesEnabled } from '../utils/workspace-scope.js'
import {
  normalizeBytes, storageWouldExceed, usagePercent, WorkspaceUsageError,
} from '../utils/workspace-usage-math.js'

export type WorkspaceDbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0]
export type WorkspaceDbExecutor = typeof db | WorkspaceDbTransaction

export interface WorkspaceQuotaStatus {
  used_bytes: number
  reserved_bytes: number
  quota_bytes: number
  default_quota_bytes: number
  custom_quota: boolean
  exceeded: boolean
  blocked: boolean
  percent: number
}

async function lockWorkspace(tx: WorkspaceDbExecutor, workspaceId: number) {
  const query = tx.select().from(schema.workspaces).where(eq(schema.workspaces.id, workspaceId))
  const [row] = await ('for' in query ? query.for('update') : query)
  if (!row || row.deletedAt || row.status !== 'active') {
    throw new WorkspaceUsageError('WORKSPACE_USAGE_INVALID', '工作室不存在或已停用')
  }
  return row
}

export async function activeWorkspaceStorageBytes(tx: WorkspaceDbExecutor, workspaceId: number): Promise<number> {
  const [row] = await tx.select({ bytes: sql<number>`COALESCE(SUM(${schema.mediaObjects.sizeBytes}), 0)` })
    .from(schema.mediaObjects)
    .where(and(eq(schema.mediaObjects.workspaceId, workspaceId), isNull(schema.mediaObjects.deletedAt)))
  return normalizeBytes(row?.bytes)
}

export async function getWorkspaceQuotaStatus(workspaceId: number): Promise<WorkspaceQuotaStatus> {
  const [workspace] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, workspaceId)).limit(1)
  if (!workspace || workspace.deletedAt || workspace.status !== 'active') {
    throw new WorkspaceUsageError('WORKSPACE_USAGE_INVALID', '工作室不存在或已停用')
  }
  const used = await activeWorkspaceStorageBytes(db, workspaceId)
  const reserved = normalizeBytes(workspace.storageReservedBytes)
  const quota = quotaOf(workspace.storageQuotaBytes)
  return {
    used_bytes: used,
    reserved_bytes: reserved,
    quota_bytes: quota,
    default_quota_bytes: defaultQuotaBytes(),
    custom_quota: workspace.storageQuotaBytes != null && workspace.storageQuotaBytes > 0,
    exceeded: used > quota,
    blocked: used + reserved >= quota,
    percent: usagePercent(used + reserved, quota),
  }
}

export async function assertWorkspaceStorageAvailable(
  tx: WorkspaceDbExecutor,
  workspaceId: number,
  estimateBytes: number,
  allowOverQuota = false,
): Promise<void> {
  const workspace = await lockWorkspace(tx, workspaceId)
  if (allowOverQuota) return
  const used = await activeWorkspaceStorageBytes(tx, workspaceId)
  const reserved = normalizeBytes(workspace.storageReservedBytes)
  const estimate = normalizeBytes(estimateBytes)
  if (storageWouldExceed(used, reserved, estimate, quotaOf(workspace.storageQuotaBytes))) {
    throw new WorkspaceUsageError('STORAGE_QUOTA_EXCEEDED', '工作室存储配额不足，请清理媒体或调整配额')
  }
}

export async function reserveWorkspaceStorage(
  tx: WorkspaceDbTransaction,
  workspaceId: number,
  estimateBytes: number,
): Promise<void> {
  const bytes = normalizeBytes(estimateBytes)
  if (!bytes) return
  await assertWorkspaceStorageAvailable(tx, workspaceId, bytes)
  await tx.update(schema.workspaces).set({
    storageReservedBytes: sql`GREATEST(${schema.workspaces.storageReservedBytes} + ${bytes}, 0)`,
    updatedAt: new Date().toISOString(),
  }).where(eq(schema.workspaces.id, workspaceId))
}

export async function releaseWorkspaceStorage(
  tx: WorkspaceDbTransaction,
  workspaceId: number,
  bytes: number,
): Promise<void> {
  const amount = normalizeBytes(bytes)
  if (!amount) return
  await tx.update(schema.workspaces).set({
    storageReservedBytes: sql`GREATEST(${schema.workspaces.storageReservedBytes} - ${amount}, 0)`,
    updatedAt: new Date().toISOString(),
  }).where(eq(schema.workspaces.id, workspaceId))
}

export async function ensureWorkspaceCapacity(workspaceId: number, estimateBytes: number): Promise<void> {
  const status = await getWorkspaceQuotaStatus(workspaceId)
  const estimate = normalizeBytes(estimateBytes)
  if (status.blocked || storageWouldExceed(status.used_bytes, status.reserved_bytes, estimate, status.quota_bytes)) {
    throw new WorkspaceUsageError('STORAGE_QUOTA_EXCEEDED', '工作室存储配额不足，请清理媒体或调整配额')
  }
}

/** 非任务输出在写盘前按 drama/user/workspace 解析归属；实际登记时仍会行锁复核。 */
export async function ensureWorkspaceCapacityFor(
  input: WorkspaceAttributionInput,
  estimateBytes: number,
): Promise<WorkspaceAttribution> {
  if (!workspacesEnabled()) return { workspaceId: null, workspaceType: null }
  const attribution = await resolveWorkspaceAttribution(input)
  if (!attribution.workspaceId) {
    throw new WorkspaceUsageError('WORKSPACE_USAGE_INVALID', '写入缺少工作室归属')
  }
  await ensureWorkspaceCapacity(attribution.workspaceId, estimateBytes)
  return attribution
}
