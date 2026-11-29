export const LANGUAGE_CODES = ['en', 'zh', 'ja', 'th', 'id', 'ko', 'ms', 'es'] as const
export type LanguageCode = typeof LANGUAGE_CODES[number]
export type LanguageSelection = 'source' | LanguageCode
export const TARGET_LANGUAGE_CODES = LANGUAGE_CODES.filter(code => code !== 'zh') as LanguageCode[]

export const LANGUAGE_REGIONS: Record<LanguageCode, string> = {
  en: 'north_america',
  zh: 'east_asia',
  ja: 'east_asia',
  ko: 'east_asia',
  th: 'southeast_asia',
  id: 'southeast_asia',
  ms: 'southeast_asia',
  es: 'latin_america',
}

export const DEFAULT_REMAKE_STYLES: Record<LanguageCode, string> = {
  en: 'western_urban',
  zh: 'korean_revenge',
  ja: 'japanese_school',
  ko: 'korean_revenge',
  th: 'southeast_idol',
  id: 'southeast_idol',
  ms: 'southeast_idol',
  es: 'latin_cinema',
}

export function isLanguageCode(value: unknown): value is LanguageCode {
  return typeof value === 'string' && (LANGUAGE_CODES as readonly string[]).includes(value)
}
