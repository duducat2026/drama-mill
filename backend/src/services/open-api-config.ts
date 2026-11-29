/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { OpenApiError } from './open-api-errors.js'

export function isOpenApiEnabled(): boolean {
  return /^(1|true|yes|on)$/i.test(process.env.OPEN_API_ENABLED || '')
}

export function assertOpenApiSecrets() {
  const missing = ['OPEN_API_HASH_SECRET', 'OPEN_CALLBACK_SECRET_KEY']
    .filter(name => !process.env[name])
  if (missing.length) throw new Error(`开放 API 缺少环境变量：${missing.join(', ')}`)
}

export function assertOpenApiEnabled() {
  if (!isOpenApiEnabled()) throw new OpenApiError('OPEN_API_DISABLED', '开放 API 当前未启用', 503)
  assertOpenApiSecrets()
}
