/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */
import 'dotenv/config'
import mysql from 'mysql2/promise'
import { resolveDatabaseConfig } from '../src/config/database.js'

try {
  const { url: _url, ...options } = resolveDatabaseConfig()
  const connection = await mysql.createConnection({ ...options, connectTimeout: 5000, charset: 'utf8mb4' })
  try {
    await connection.query('SELECT 1')
  } finally {
    await connection.end()
  }
  console.log('[deploy] MySQL 连接正常')
} catch (error) {
  console.error(`[deploy][ERROR] MySQL 连接失败：${(error as Error).message}`)
  process.exit(1)
}
