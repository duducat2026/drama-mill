/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 抽帧时间纯函数：百分比归一化与 EOF 夹取，不依赖数据库或 FFmpeg。 */
export function normalizeFramePercent(value: unknown): number {
  if (value == null || value === '') return 50
  const percent = Number(value)
  if (!Number.isFinite(percent)) return 50
  return Math.min(100, Math.max(0, Math.round(percent * 100) / 100))
}

/** 100% 取最后一毫秒之前，0% 取首帧；非法时长直接拒绝。 */
export function frameSeekMs(durationMs: number, percent: unknown): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) throw new Error('视频时长无效')
  const normalized = normalizeFramePercent(percent)
  if (normalized === 100) return Math.max(0, Math.floor(durationMs) - 1)
  return Math.min(Math.floor(durationMs) - 1, Math.max(0, Math.round(durationMs * normalized / 100)))
}

/** EOF 前 1ms 可能落在最后一帧之后；解码时退回一个帧间隔，避免空输出。 */
export function frameExtractionSeekMs(durationMs: number, percent: unknown, frameIntervalMs: number): number {
  const seekMs = frameSeekMs(durationMs, percent)
  if (seekMs < Math.floor(durationMs) - 1) return seekMs
  const interval = Number.isFinite(frameIntervalMs) && frameIntervalMs > 0 ? frameIntervalMs : 40
  return Math.max(0, Math.min(seekMs, Math.floor(durationMs - interval)))
}
