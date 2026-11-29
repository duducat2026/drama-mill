/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** U8 非任务输出估算：写盘前预检，实际登记仍按真实文件大小结算。 */
import fs from 'node:fs'
import { getAbsolutePath } from '../utils/storage-core.js'
import { normalizeBytes } from '../utils/workspace-usage-math.js'

export const VIDEO_OUTPUT_OVERHEAD_BYTES = 512 * 1024
export const VIDEO_OUTPUT_MULTIPLIER = 1.25

export interface OutputEstimateOptions {
  overheadBytes?: number
  multiplier?: number
}

export function estimateStoredOutputBytes(
  paths: Array<string | null | undefined>,
  options: OutputEstimateOptions = {},
): number {
  const sourceBytes = paths.reduce((total, relativePath) => {
    if (!relativePath) return total
    const absolute = getAbsolutePath(relativePath)
    const info = fs.statSync(absolute)
    if (!info.isFile()) throw new Error('输出估算素材不是普通文件')
    return total + info.size
  }, 0)
  const multiplier = Math.max(1, Number(options.multiplier) || 1)
  return normalizeBytes(sourceBytes * multiplier + normalizeBytes(options.overheadBytes))
}
