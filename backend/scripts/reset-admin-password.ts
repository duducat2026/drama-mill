/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */
import 'dotenv/config'
import fs from 'node:fs'
import { randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import mysql from 'mysql2/promise'
import { resolveDatabaseConfig } from '../src/config/database.js'

function usage(): never {
  console.log('用法: npm run reset-admin-password -- [--username <管理员名>] [--password-file <口令文件>]')
  process.exit(0)
}

function parseArgs(): { username: string; passwordFile: string } {
  let username = 'drama-mill'
  let passwordFile = ''
  for (let index = 2; index < process.argv.length; index++) {
    const arg = process.argv[index]
    if (arg === '--help' || arg === '-h') usage()
    if (arg === '--username' && process.argv[index + 1]) username = process.argv[++index].trim()
    else if (arg === '--password-file' && process.argv[index + 1]) passwordFile = process.argv[++index]
    else throw new Error(`未知参数或缺少值: ${arg}`)
  }
  if (!username || username.length > 64 || /[\x00-\x1f\x7f]/.test(username)) throw new Error('管理员用户名无效')
  return { username, passwordFile }
}

function readPassword(file: string): { password: string; generated: boolean } {
  if (!file) return { password: randomBytes(24).toString('base64url'), generated: true }
  const stat = fs.lstatSync(file)
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('口令文件必须是普通文件，不能是符号链接')
  const password = fs.readFileSync(file, 'utf8').replace(/\r?\n$/, '')
  return { password, generated: false }
}

async function main(): Promise<void> {
  const { username, passwordFile } = parseArgs()
  const { password, generated } = readPassword(passwordFile)
  const bytes = Buffer.byteLength(password, 'utf8')
  if (bytes < 12) throw new Error('管理员口令至少需要 12 个字节')
  if (bytes > 72) throw new Error('管理员口令不能超过 72 个字节（bcrypt 上限）')
  if (/[\x00-\x1f\x7f]/.test(password)) throw new Error('管理员口令不能包含控制字符')

  const { url: _url, ...options } = resolveDatabaseConfig()
  const connection = await mysql.createConnection({ ...options, charset: 'utf8mb4' })
  try {
    await connection.beginTransaction()
    const [rows] = await connection.query(
      'SELECT id, role FROM users WHERE username = ? LIMIT 1 FOR UPDATE',
      [username],
    )
    const user = (rows as { id: number; role: string }[])[0]
    if (!user) throw new Error(`管理员不存在: ${username}`)
    if (user.role !== 'admin') throw new Error(`账号不是管理员: ${username}`)
    await connection.query(
      'UPDATE users SET password_hash = ?, token_version = token_version + 1, updated_at = ? WHERE id = ?',
      [bcrypt.hashSync(password, 10), new Date().toISOString(), user.id],
    )
    await connection.commit()
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    throw error
  } finally {
    await connection.end()
  }

  console.log(`[reset-admin-password] 管理员口令已重置: ${username}`)
  console.log('[reset-admin-password] 该账号的旧 JWT 已全部失效')
  if (generated) console.log(`[reset-admin-password] 新口令（仅本次显示）: ${password}`)
}

main().catch((error) => {
  console.error(`[reset-admin-password][ERROR] ${(error as Error).message}`)
  process.exitCode = 1
})
