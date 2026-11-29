/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

const DEFAULT_OUTPUT_GRACE_MS = 10 * 60_000
const MIN_OUTPUT_GRACE_MS = 30_000
const MAX_OUTPUT_GRACE_MS = 60 * 60_000

/** 产物落盘宽限期：读取环境变量并限制在合理区间，避免永久悬挂或误杀慢存储。 */
export function openOutputGraceMs(raw = process.env.OPEN_OUTPUT_GRACE_MS): number {
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_OUTPUT_GRACE_MS
  return Math.min(MAX_OUTPUT_GRACE_MS, Math.max(MIN_OUTPUT_GRACE_MS, parsed))
}

/** 上游完成后仍未取得合法产物，超过宽限期即转入稳定失败，不再无限轮询。 */
export function outputWaitExpired(completedAt: string | null, currentMs: number, graceMs: number): boolean {
  const completedMs = Date.parse(completedAt || '')
  if (!Number.isFinite(completedMs)) return true
  return currentMs - completedMs >= Math.max(0, graceMs)
}
