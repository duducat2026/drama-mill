/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** AI 配置共享类型、厂商白名单与 settings 解析；不依赖数据库。 */
import { joinProviderUrl } from './adapters/url.js'
import type { AIConfig } from './adapters/types.js'

export type { AIConfig } from './adapters/types.js'
export type ServiceType = 'text' | 'image' | 'video' | 'tts'

function pickSettingNumber(settingsRaw: string | null | undefined, key: string, positiveOnly = false): number | null {
  if (!settingsRaw) return null
  try {
    const value = JSON.parse(settingsRaw)?.[key]
    if (typeof value !== 'number' || !Number.isFinite(value)) return null
    return positiveOnly && value <= 0 ? null : value
  } catch {
    return null
  }
}

export function parseConfigTemperature(settingsRaw: string | null | undefined): number | null {
  return pickSettingNumber(settingsRaw, 'temperature')
}

export function parseConfigQpm(settingsRaw: string | null | undefined): number | null {
  return pickSettingNumber(settingsRaw, 'qpm', true)
}

export const officialProviders: Record<ServiceType, readonly string[]> = {
  text: ['openai', 'gemini', 'volcengine', 'dashscope', 'token-plan', 'model-router'],
  image: ['openai', 'gemini', 'volcengine', 'dashscope', 'token-plan', 'model-router'],
  video: ['volcengine', 'minimax', 'dashscope', 'token-plan', 'model-router'],
  tts: ['dashscope', 'openai', 'token-plan'],
}

export function isOfficialProvider(serviceType?: string | null, provider?: string | null): boolean {
  const allowed = officialProviders[serviceType as ServiceType]
  return !!allowed && allowed.includes((provider || '').toLowerCase())
}

export function getTextProviderBaseUrl(config: AIConfig) {
  const provider = config.provider.toLowerCase()
  if (provider === 'openai' || provider === 'model-router') return joinProviderUrl(config.baseUrl, '/v1', '')
  if (provider === 'token-plan') return joinProviderUrl(config.baseUrl, '/compatible-mode/v1', '')
  if (provider === 'gemini') return joinProviderUrl(config.baseUrl, '/v1beta', '')
  if (provider === 'volcengine') return joinProviderUrl(config.baseUrl, '/api/v3', '')
  return config.baseUrl
}
