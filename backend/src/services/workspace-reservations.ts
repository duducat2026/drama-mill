/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** U8 任务预留：params 标记 + task 行锁，保证完成/失败并发只释放一次。 */
import { eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { parseTaskParams, type SysTaskRecord } from './generation-shared.js'
import { releaseWorkspaceCost } from './workspace-costs.js'
import { releaseWorkspaceStorage, type WorkspaceDbTransaction } from './workspace-quota.js'
import {
  readWorkspaceReservation, writeWorkspaceReservation, WorkspaceUsageError,
  type WorkspaceReservation,
} from '../utils/workspace-usage-math.js'

export type ReservationKind = 'storage' | 'cost'
export type ReservationSelection = ReservationKind | 'all'

function selectedKinds(selection: ReservationSelection): ReservationKind[] {
  return selection === 'all' ? ['storage', 'cost'] : [selection]
}

async function releaseLockedReservations(
  tx: WorkspaceDbTransaction,
  task: SysTaskRecord,
  selection: ReservationSelection,
): Promise<void> {
  const params = parseTaskParams(task.params)
  const reservation = readWorkspaceReservation(params)
  if (!reservation) return
  if (reservation.workspaceId !== task.workspaceId) {
    throw new WorkspaceUsageError('WORKSPACE_USAGE_INVALID', '任务预留与工作室归属不一致')
  }
  let changed = false
  const next: WorkspaceReservation = { ...reservation }
  for (const kind of selectedKinds(selection)) {
    if (kind === 'storage' && !next.storageReleased) {
      await releaseWorkspaceStorage(tx, reservation.workspaceId, reservation.storageBytes)
      next.storageReleased = true
      changed = true
    }
    if (kind === 'cost' && !next.costReleased) {
      await releaseWorkspaceCost(tx, reservation.workspaceId, reservation.costCny)
      next.costReleased = true
      changed = true
    }
  }
  if (changed) {
    await tx.update(schema.sysTask).set({ params: JSON.stringify(writeWorkspaceReservation(params, next)) })
      .where(eq(schema.sysTask.id, task.id))
  }
}

export async function releaseTaskReservations(
  tx: WorkspaceDbTransaction,
  taskId: number,
  selection: ReservationSelection,
  expectedStatus?: string,
): Promise<SysTaskRecord | null> {
  const [task] = await tx.select().from(schema.sysTask).where(eq(schema.sysTask.id, taskId)).for('update')
  if (!task || (expectedStatus && task.status !== expectedStatus)) return null
  await releaseLockedReservations(tx, task, selection)
  return task
}

export async function releaseTaskReservationsById(taskId: number, selection: ReservationSelection): Promise<void> {
  await db.transaction(async (tx) => {
    await releaseTaskReservations(tx, taskId, selection)
  })
}

/** 终态与释放同事务；迟到的完成/失败不能覆盖已终态任务。 */
export async function transitionReservedTask(
  taskId: number,
  expectedStatus: string,
  updates: Partial<typeof schema.sysTask.$inferInsert>,
  selection: ReservationSelection,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [task] = await tx.select().from(schema.sysTask).where(eq(schema.sysTask.id, taskId)).for('update')
    if (!task || task.status !== expectedStatus) return false
    await releaseLockedReservations(tx, task, selection)
    const [result] = await tx.update(schema.sysTask).set(updates)
      .where(eq(schema.sysTask.id, taskId))
    return (result?.affectedRows ?? 0) > 0
  })
}
