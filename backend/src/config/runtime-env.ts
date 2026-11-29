/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */
import fs from 'fs'
import path from 'path'
import { randomUUID } from 'crypto'
import { fileURLToPath } from 'url'
import { resolveDatabaseConfig } from './database.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const backendRoot = path.resolve(here, '../..')
const repoRoot = path.resolve(backendRoot, '..')
const enabled = (value?: string) => /^(1|true|yes|on)$/i.test(value || '')
const placeholder = /^(?:change[_-]?me|replace[_-]?me|your[_-].*|example|test|dummy|placeholder|secret|password)$/i

function fail(message: string): never {
  throw new Error(`[启动预检] ${message}`)
}

function secretValue(name: string, value: string | undefined, minLength = 32): string {
  const secret = (value || '').trim()
  if (!secret) fail(`${name} 未配置`)
  if (placeholder.test(secret)) fail(`${name} 仍使用公开占位值，请生成强随机密钥`)
  if (secret.length < minLength) fail(`${name} 长度不足 ${minLength} 个字符`)
  return secret
}

function validateDatabase(env: NodeJS.ProcessEnv): void {
  let config: ReturnType<typeof resolveDatabaseConfig>
  try {
    config = resolveDatabaseConfig(env)
  } catch (error) {
    fail((error as Error).message)
  }
  const passwordName = env.DATABASE_URL ? 'DATABASE_URL 密码' : 'MYSQL_PASSWORD'
  secretValue(passwordName, config.password, 12)
  if (fs.existsSync('/.dockerenv') && ['localhost', '127.0.0.1', '::1'].includes(config.host)) {
    fail('容器内数据库不能指向 localhost；Compose 请使用 mysql:3306')
  }
}

function validateOrigins(env: NodeJS.ProcessEnv): void {
  const origins = (env.CORS_ORIGINS || 'http://localhost:3013,http://localhost:5679,http://127.0.0.1:5679')
    .split(',').map(item => item.trim()).filter(Boolean)
  if (!origins.length) fail('CORS_ORIGINS 至少需要配置一个来源')
  for (const origin of origins) {
    let url: URL
    try {
      url = new URL(origin)
    } catch {
      fail(`CORS_ORIGINS 来源格式无效：${origin}`)
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin || origin === '*') {
      fail(`CORS_ORIGINS 来源必须为完整的 HTTP(S) 地址且不能是 *：${origin}`)
    }
  }
}

function validateCallbackHosts(env: NodeJS.ProcessEnv): void {
  const hosts = (env.OPEN_CALLBACK_ALLOWED_HOSTS || '').split(',').map(item => item.trim()).filter(Boolean)
  for (const host of hosts) {
    if (host.includes('://') || /[/:*\s]/.test(host) || !/^[a-z0-9.-]+$/i.test(host)) {
      fail(`OPEN_CALLBACK_ALLOWED_HOSTS 只能填写不带协议、端口和路径的主机名：${host}`)
    }
  }
}

function validateOptionalUrl(env: NodeJS.ProcessEnv): void {
  const raw = (env.PUBLIC_BASE_URL || '').trim()
  if (!raw) return
  try {
    const url = new URL(raw)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      fail('PUBLIC_BASE_URL 必须是不含凭据的 HTTP(S) 地址')
    }
  } catch {
    fail('PUBLIC_BASE_URL 格式无效')
  }
}

/** 校验运行密钥与网络参数；不连接数据库，也不打印任何密钥值。 */
export function validateRuntimeEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const warnings: string[] = []
  const port = Number(env.PORT || 5679)
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail('PORT 必须是 1–65535 的整数')
  for (const name of ['HOST_UID', 'HOST_GID']) {
    if (!env[name]) continue
    const value = Number(env[name])
    if (!Number.isInteger(value) || value <= 0) fail(`${name} 必须是大于 0 的整数，禁止以 root 运行应用`)
  }

  validateDatabase(env)
  secretValue('JWT_SECRET', env.JWT_SECRET)
  validateOrigins(env)
  validateOptionalUrl(env)

  if (enabled(env.OPEN_API_ENABLED)) {
    secretValue('OPEN_API_HASH_SECRET', env.OPEN_API_HASH_SECRET)
    secretValue('OPEN_CALLBACK_SECRET_KEY', env.OPEN_CALLBACK_SECRET_KEY)
    validateCallbackHosts(env)
  }

  if (enabled(env.WORKSPACES_ENABLED)) {
    const legacy = (env.WORKSPACE_MEDIA_SECRET || '').trim()
    if (legacy && !(env.MEDIA_SIGNING_SECRET || '').trim()) {
      warnings.push('WORKSPACE_MEDIA_SECRET 已废弃，请迁移到 MEDIA_SIGNING_SECRET')
    }
    secretValue('MEDIA_SIGNING_SECRET', env.MEDIA_SIGNING_SECRET || legacy)
  }
  return warnings
}

export interface StorageLayout {
  root: string
  workspace: string
  directories: string[]
}

/** 存储路径相对 backend 工作目录解析，供启动预检与备份恢复共用。 */
export function resolveStorageLayout(env: NodeJS.ProcessEnv = process.env): StorageLayout {
  const root = path.resolve(env.STORAGE_PATH || path.join(repoRoot, 'data', 'static'))
  const workspace = path.resolve(env.WORKSPACE_PATH || path.join(backendRoot, 'workspace'))
  const directories = [...new Set([
    root,
    path.resolve(env.ASSET_PATH || path.join(root, 'images')),
    path.resolve(env.VIDEO_PATH || path.join(root, 'videos')),
    path.resolve(env.MERGED_PATH || path.join(root, 'merged')),
    path.resolve(env.UPLOAD_PATH || path.join(root, 'uploads')),
    path.resolve(env.AUDIO_PATH || path.join(root, 'audio')),
    path.resolve(env.TEMP_PATH || path.join(root, 'temp')),
    workspace,
    path.join(workspace, 'skills'),
  ])]
  return { root, workspace, directories }
}

/** 创建存储与 Agent 工作目录，并通过临时文件验证可写。 */
export function prepareStorageDirectories(env: NodeJS.ProcessEnv = process.env): string[] {
  const directories = resolveStorageLayout(env).directories
  for (const dir of directories) {
    try {
      fs.mkdirSync(dir, { recursive: true })
      fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK)
      const probe = path.join(dir, `.drama-mill-write-test-${randomUUID()}`)
      fs.writeFileSync(probe, 'ok', { flag: 'wx' })
      fs.unlinkSync(probe)
    } catch (error) {
      fail(`目录不可写：${dir}（${(error as Error).message}）`)
    }
  }
  return directories
}

export function prepareRuntimeEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  const warnings = validateRuntimeEnv(env)
  prepareStorageDirectories(env)
  return warnings
}
