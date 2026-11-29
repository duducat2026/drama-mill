/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { createHash } from 'crypto'

const PROMPT_KEY = /^(prompt|negative_?prompt|extended_?prompt|final_?prompt)$/i

export function isPromptKey(key: string): boolean {
  return PROMPT_KEY.test(key)
}

/** 提示词只保留长度与摘要，正文不得进入审计或运行日志。 */
export function promptMetadata(value: string): { length: number; sha256: string } {
  return {
    length: value.length,
    sha256: createHash('sha256').update(value).digest('hex'),
  }
}
