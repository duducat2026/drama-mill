/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** U8 配额与预算纯函数：UTC 月窗口、估算、预留标记与治理错误。 */
export const WORKSPACE_RESERVATION_KEY = '_workspaceReservation'

export interface WorkspaceReservation {
  workspaceId: number
  storageBytes: number
  costCny: number
  storageReleased: boolean
  costReleased: boolean
}

export type WorkspaceUsageErrorCode =
  | 'STORAGE_QUOTA_EXCEEDED'
  | 'MONTHLY_BUDGET_EXCEEDED'
  | 'PRICE_MISSING'
  | 'WORKSPACE_USAGE_INVALID'

export class WorkspaceUsageError extends Error {
  readonly status = 409
  constructor(readonly code: WorkspaceUsageErrorCode, message: string) {
    super(message)
    this.name = 'WorkspaceUsageError'
  }
}

export function normalizeBytes(value: unknown): number {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(0, Math.ceil(number)) : 0
}

export function normalizeMoney(value: unknown): number {
  const number = Number(value)
  return Number.isFinite(number) ? Math.round(Math.max(0, number) * 1_000_000) / 1_000_000 : 0
}

export function usagePercent(used: number, quota: number | null): number {
  return quota == null || quota <= 0 ? 0 : Math.round(used / quota * 1000) / 10
}

export function storageWouldExceed(used: number, reserved: number, estimate: number, quota: number | null): boolean {
  return quota != null && used + reserved + estimate > quota
}

export function budgetWouldExceed(used: number, reserved: number, estimate: number, budget: number | null): boolean {
  return budget != null && used + reserved + estimate > budget
}

export function utcMonthWindow(at: Date = new Date()): { start: string; end: string; month: string } {
  const startDate = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1))
  const endDate = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1))
  return {
    start: startDate.toISOString(),
    end: endDate.toISOString(),
    month: startDate.toISOString().slice(0, 7),
  }
}

export function estimateImageStorageBytes(size?: unknown): number {
  const match = /^(\d+)x(\d+)$/.exec(String(size || '1920x1080'))
  const width = match ? Number(match[1]) : 1920
  const height = match ? Number(match[2]) : 1080
  const pixels = Math.max(1, width * height)
  return Math.max(512 * 1024, Math.ceil(pixels * 2)) + 256 * 1024
}

export function estimateVideoStorageBytes(resolution?: unknown, seconds?: unknown): number {
  const megabits = ({ '480p': 2.5, '720p': 5, '1080p': 8, '2K': 12 } as Record<string, number>)[String(resolution || '720p')] || 5
  const duration = Math.max(0, Number(seconds) || 0)
  return Math.ceil(megabits * 1_000_000 / 8 * duration) + 512 * 1024
}

export function estimateTtsStorageBytes(chars: number): number {
  return normalizeBytes(Number(chars) * 16)
}

export function estimateOutputTokens(inputChars: number): number {
  return normalizeBytes(Number(inputChars) * 1.5)
}

export function readWorkspaceReservation(params: Record<string, unknown> | null | undefined): WorkspaceReservation | null {
  const raw = params?.[WORKSPACE_RESERVATION_KEY]
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const value = raw as Record<string, unknown>
  const workspaceId = Number(value.workspaceId)
  if (!Number.isInteger(workspaceId) || workspaceId <= 0) return null
  return {
    workspaceId,
    storageBytes: normalizeBytes(value.storageBytes),
    costCny: normalizeMoney(value.costCny),
    storageReleased: value.storageReleased === true,
    costReleased: value.costReleased === true,
  }
}

export function writeWorkspaceReservation(
  params: Record<string, unknown>,
  reservation: WorkspaceReservation,
): Record<string, unknown> {
  return { ...params, [WORKSPACE_RESERVATION_KEY]: reservation }
}
