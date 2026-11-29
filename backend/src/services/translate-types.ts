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

/** U5 共享语言与翻译状态词表；不依赖数据库，供前后端契约与纯函数测试复用。 */
import type { subtitleTranslations } from '../db/schema-overseas.js'

export const LANGUAGE_CODES = ['en', 'zh', 'ja', 'th', 'id', 'ko', 'ms', 'es'] as const
export type LanguageCode = typeof LANGUAGE_CODES[number]
export type LanguageSelection = LanguageCode | 'source'

/** MP4 mov_text 字幕轨使用 ISO 639-2；source 固定沿用中文源字幕。 */
export const LANGUAGE_ISO_639_2: Record<LanguageCode, string> = {
  en: 'eng', zh: 'chi', ja: 'jpn', th: 'tha', id: 'ind', ko: 'kor', ms: 'msa', es: 'spa',
}

export function languageToIso6392(value: LanguageSelection | null | undefined): string {
  return value && value !== 'source' ? LANGUAGE_ISO_639_2[value] : 'chi'
}

export const TRANSLATION_STATUSES = ['pending', 'translating', 'completed', 'failed', 'stale'] as const
export type TranslationStatus = typeof TRANSLATION_STATUSES[number]

export const AUDIO_STATUSES = ['pending', 'running', 'completed', 'failed', 'stale'] as const
export type AudioStatus = typeof AUDIO_STATUSES[number]

export type SubtitleTranslationRow = typeof subtitleTranslations.$inferSelect

export function isLanguageCode(value: unknown): value is LanguageCode {
  return typeof value === 'string' && (LANGUAGE_CODES as readonly string[]).includes(value)
}

export function parseLanguageCode(value: unknown): LanguageCode | null {
  if (typeof value !== 'string') return null
  const normalized = value.trim().toLowerCase()
  return isLanguageCode(normalized) ? normalized : null
}

export function parseLanguageSelection(value: unknown): LanguageSelection | null {
  if (value == null || value === '' || value === 'source') return 'source'
  return parseLanguageCode(value)
}
