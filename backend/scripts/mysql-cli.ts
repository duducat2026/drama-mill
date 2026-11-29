/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DatabaseConfig } from '../src/config/database.js'

function optionValue(value: string): string {
  if (/[\x00-\x1f\x7f]/.test(value)) throw new Error('数据库 CLI 凭据不能包含控制字符')
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function runTool(tool: 'mysqldump' | 'mysql', config: DatabaseConfig, args: string[], io: { input?: string; output?: string }): void {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'drama-mill-mysql-'))
  const defaults = path.join(temp, 'client.cnf')
  const binary = process.env[tool === 'mysqldump' ? 'MYSQL_DUMP_BIN' : 'MYSQL_CLIENT_BIN'] || tool
  let inputFd: number | undefined
  let outputFd: number | undefined
  try {
    fs.writeFileSync(defaults, [
      '[client]',
      `host=${optionValue(config.host)}`,
      `port=${config.port}`,
      `user=${optionValue(config.user)}`,
      `password=${optionValue(config.password)}`,
      'default-character-set=utf8mb4',
      '',
    ].join('\n'), { mode: 0o600 })
    if (io.input) inputFd = fs.openSync(io.input, 'r')
    if (io.output) outputFd = fs.openSync(io.output, 'w', 0o600)
    const result = spawnSync(binary, [`--defaults-extra-file=${defaults}`, ...args, config.database], {
      stdio: [inputFd ?? 'ignore', outputFd ?? 'inherit', 'inherit'],
    })
    if (result.error) throw new Error(`无法执行 ${tool}：${result.error.message}；请安装 MySQL 客户端`)
    if (result.status !== 0) throw new Error(`${tool} 执行失败（退出码 ${result.status ?? 'unknown'}）`)
  } finally {
    if (inputFd !== undefined) fs.closeSync(inputFd)
    if (outputFd !== undefined) fs.closeSync(outputFd)
    fs.rmSync(temp, { recursive: true, force: true })
  }
}

export function dumpDatabase(config: DatabaseConfig, output: string): void {
  runTool('mysqldump', config, [
    '--single-transaction',
    '--quick',
    '--hex-blob',
    '--no-tablespaces',
    '--set-gtid-purged=OFF',
  ], { output })
}

export function restoreDatabase(config: DatabaseConfig, input: string): void {
  runTool('mysql', config, ['--binary-mode'], { input })
}
