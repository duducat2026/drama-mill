/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** U8 月度预算：当前月 usage 实际成本 + workspace 原子预留。 */
import { and, eq, gte, lt, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import {
  budgetWouldExceed, normalizeMoney, usagePercent, utcMonthWindow, WorkspaceUsageError,
} from '../utils/workspace-usage-math.js'
import type { WorkspaceDbExecutor, WorkspaceDbTransaction } from './workspace-quota.js'

export interface WorkspaceCostStatus {
  month: string
  used_cny: number
  reserved_cny: number
  budget_cny: number | null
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

export async function currentMonthWorkspaceCost(
  tx: WorkspaceDbExecutor,
  workspaceId: number,
  window = utcMonthWindow(),
): Promise<number> {
  const [row] = await tx.select({ cost: sql<number>`COALESCE(SUM(${schema.usageRecords.cost}), 0)` })
    .from(schema.usageRecords)
    .where(and(
      eq(schema.usageRecords.workspaceId, workspaceId),
      gte(schema.usageRecords.createdAt, window.start),
      lt(schema.usageRecords.createdAt, window.end),
    ))
  return normalizeMoney(row?.cost)
}

export async function getWorkspaceCostStatus(workspaceId: number): Promise<WorkspaceCostStatus> {
  const [workspace] = await db.select().from(schema.workspaces).where(eq(schema.workspaces.id, workspaceId)).limit(1)
  if (!workspace || workspace.deletedAt || workspace.status !== 'active') {
    throw new WorkspaceUsageError('WORKSPACE_USAGE_INVALID', '工作室不存在或已停用')
  }
  const window = utcMonthWindow()
  const used = await currentMonthWorkspaceCost(db, workspaceId, window)
  const reserved = normalizeMoney(workspace.monthlyCostReservedCny)
  const budget = workspace.monthlyCostBudgetCny == null ? null : normalizeMoney(workspace.monthlyCostBudgetCny)
  return {
    month: window.month,
    used_cny: used,
    reserved_cny: reserved,
    budget_cny: budget,
    exceeded: budget != null && used > budget,
    blocked: budget != null && used + reserved >= budget,
    percent: usagePercent(used + reserved, budget),
  }
}

export async function reserveWorkspaceCost(
  tx: WorkspaceDbTransaction,
  workspaceId: number,
  estimateCny: number,
  priceMissing: boolean,
): Promise<void> {
  const workspace = await lockWorkspace(tx, workspaceId)
  const budget = workspace.monthlyCostBudgetCny == null ? null : normalizeMoney(workspace.monthlyCostBudgetCny)
  const amount = normalizeMoney(estimateCny)
  if (budget != null && priceMissing) {
    throw new WorkspaceUsageError('PRICE_MISSING', '月度预算已启用，但该模型缺少可计价目')
  }
  const used = await currentMonthWorkspaceCost(tx, workspaceId)
  const reserved = normalizeMoney(workspace.monthlyCostReservedCny)
  if (budgetWouldExceed(used, reserved, amount, budget)) {
    throw new WorkspaceUsageError('MONTHLY_BUDGET_EXCEEDED', '工作室月度成本预算不足')
  }
  if (!amount) return
  await tx.update(schema.workspaces).set({
    monthlyCostReservedCny: sql`GREATEST(${schema.workspaces.monthlyCostReservedCny} + ${amount}, 0)`,
    updatedAt: new Date().toISOString(),
  }).where(eq(schema.workspaces.id, workspaceId))
}

export async function releaseWorkspaceCost(
  tx: WorkspaceDbTransaction,
  workspaceId: number,
  amountCny: number,
): Promise<void> {
  const amount = normalizeMoney(amountCny)
  if (!amount) return
  await tx.update(schema.workspaces).set({
    monthlyCostReservedCny: sql`GREATEST(${schema.workspaces.monthlyCostReservedCny} - ${amount}, 0)`,
    updatedAt: new Date().toISOString(),
  }).where(eq(schema.workspaces.id, workspaceId))
}

export async function ensureWorkspaceBudgetAvailable(workspaceId: number): Promise<void> {
  const status = await getWorkspaceCostStatus(workspaceId)
  if (status.budget_cny != null && status.blocked) {
    throw new WorkspaceUsageError('MONTHLY_BUDGET_EXCEEDED', '工作室月度成本预算不足')
  }
}
