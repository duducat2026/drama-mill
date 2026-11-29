/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */
import 'dotenv/config'
import { prepareRuntimeEnv } from './config/runtime-env.js'

try {
  for (const warning of prepareRuntimeEnv()) console.warn(`[startup] ${warning}`)
  await import('./index.js')
} catch (error) {
  console.error('[FATAL] Drama Mill 启动失败：', (error as Error).message)
  process.exit(1)
}
