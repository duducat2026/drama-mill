/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 翻译协议纯函数：不依赖数据库，供 runner 与契约测试共用。 */
import { createHash } from 'node:crypto'
import type { LanguageCode } from './translate-types.js'

export const LANGUAGE_NAMES: Record<LanguageCode, string> = {
  en: '英语', zh: '中文', ja: '日语', th: '泰语', id: '印尼语', ko: '韩语', ms: '马来语', es: '西班牙语',
}

export function hashTranslationText(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

export function parseTranslationPayload(raw: string, expectedIds: number[]): Map<number, string> {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const value = JSON.parse(cleaned)
  if (!Array.isArray(value) || value.length !== expectedIds.length) throw new Error('翻译结果数量不匹配')
  const expected = new Set(expectedIds)
  const output = new Map<number, string>()
  for (const item of value) {
    const id = Number(item?.id)
    const text = typeof item?.text === 'string' ? item.text.trim() : ''
    if (!expected.has(id) || output.has(id) || !text) throw new Error('翻译结果 ID 或文本不合法')
    output.set(id, text)
  }
  if (output.size !== expectedIds.length) throw new Error('翻译结果 ID 不完整')
  return output
}
