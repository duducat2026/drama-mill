/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */
import fs from 'node:fs'

export interface DatabaseConfig {
  url: string
  host: string
  port: number
  user: string
  password: string
  database: string
}

function decode(value: string, label: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    throw new Error(`${label} 包含无效的百分号编码`)
  }
}

function validPort(value: string): number {
  const port = Number(value)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('MYSQL_PORT 必须是 1–65535 的整数')
  }
  return port
}

function validDatabaseName(value: string): boolean {
  return Boolean(value) && !value.startsWith('-') && !/[/\\?#\x00-\x1f\x7f]/.test(value)
}

function parseUrl(raw: string): DatabaseConfig {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error('DATABASE_URL 格式无效')
  }
  if (url.protocol !== 'mysql:') throw new Error('DATABASE_URL 必须使用 mysql:// 协议')
  if (!url.hostname || !url.username || !url.password) {
    throw new Error('DATABASE_URL 必须包含主机、用户名和密码')
  }
  const database = decode(url.pathname.replace(/^\/+/, ''), 'DATABASE_URL 数据库名')
  if (!validDatabaseName(database)) {
    throw new Error('DATABASE_URL 必须指定有效的数据库名')
  }
  const user = decode(url.username, 'DATABASE_URL 用户名')
  const password = decode(url.password, 'DATABASE_URL 密码')
  if (/[\x00-\x1f\x7f]/.test(user) || /[\x00-\x1f\x7f]/.test(password)) {
    throw new Error('DATABASE_URL 用户名或密码不能包含控制字符')
  }
  return {
    url: raw.trim(),
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: url.port ? validPort(url.port) : 3306,
    user,
    password,
    database,
  }
}

function urlHost(host: string): string {
  if (host.includes(':') && !host.startsWith('[')) return `[${host}]`
  return host
}

/** 无副作用解析数据库配置；应用启动、连通性检查与运维 CLI 共用。 */
export function resolveDatabaseConfig(
  env: NodeJS.ProcessEnv = process.env,
  insideContainer = fs.existsSync('/.dockerenv'),
): DatabaseConfig {
  const raw = (env.DATABASE_URL || '').trim()
  if (raw) return parseUrl(raw)

  const user = (env.MYSQL_USER || '').trim()
  const password = env.MYSQL_PASSWORD || ''
  if (!user || !password) {
    throw new Error('未配置 DATABASE_URL，且 MYSQL_USER 或 MYSQL_PASSWORD 为空')
  }
  if (/[\x00-\x1f\x7f]/.test(user) || /[\x00-\x1f\x7f]/.test(password)) {
    throw new Error('MYSQL_USER 或 MYSQL_PASSWORD 不能包含控制字符')
  }
  const host = (env.MYSQL_HOST || (insideContainer ? 'host.docker.internal' : '127.0.0.1')).trim()
  if (!host || /[\s/@?#\x00-\x1f\x7f]/.test(host)) throw new Error('MYSQL_HOST 必须是主机名或 IP 地址')
  const port = validPort(env.MYSQL_PORT || '3306')
  const database = (env.MYSQL_DATABASE || 'drama_mill').trim()
  if (!validDatabaseName(database)) {
    throw new Error('MYSQL_DATABASE 必须是有效的数据库名')
  }
  return {
    url: `mysql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${urlHost(host)}:${port}/${encodeURIComponent(database)}`,
    host,
    port,
    user,
    password,
    database,
  }
}

export function resolveDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return resolveDatabaseConfig(env).url
}
