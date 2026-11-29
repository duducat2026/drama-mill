/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** AI 配置对外序列化：API Key 只写不读，member 仅见元数据。 */
import { toSnakeCase } from '../utils/transform.js'

export function maskApiKey(key: string | null | undefined): string {
  if (!key) return ''
  if (key.length <= 8) return '****'
  return `${key.slice(0, 4)}****${key.slice(-4)}`
}

export function sanitizeAiConfig(row: any): Record<string, any> {
  const rawKey = typeof row?.apiKey === 'string' ? row.apiKey : typeof row?.api_key === 'string' ? row.api_key : ''
  const output = { ...toSnakeCase(row ?? {}) } as Record<string, any>
  delete output.apiKey
  delete output.api_key
  return { ...output, api_key_masked: maskApiKey(rawKey), has_api_key: !!rawKey }
}

/** member 看不到 Base URL、创建者和密钥片段，只保留判断与选择配置所需的元数据。 */
export function sanitizeAiConfigMetadata(row: any): Record<string, any> {
  const safe = sanitizeAiConfig(row)
  const metadata: Record<string, unknown> = {}
  for (const key of [
    'id', 'workspace_id', 'service_type', 'provider', 'name', 'model', 'priority',
    'is_default', 'is_active', 'temperature', 'qpm', 'created_at', 'updated_at', 'has_api_key',
  ]) {
    if (key in safe) metadata[key] = safe[key]
  }
  return metadata
}

export function aiConfigBrief(row: any): Record<string, any> {
  return {
    id: row.id,
    name: row.name || '',
    provider: row.provider || '',
    service_type: row.serviceType,
    base_url: row.baseUrl || '',
    api_key_masked: maskApiKey(row.apiKey),
    is_active: !!row.isActive,
    missing: false,
  }
}
