/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */
import 'dotenv/config'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveDatabaseConfig } from '../src/config/database.js'
import { createFileArchive, fileTargets, isWithin, sha256File } from './backup-files.js'
import { dumpDatabase } from './mysql-cli.js'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function usage(): never {
  console.log('用法: npm run backup -- [--output <备份目录>]')
  process.exit(0)
}

function parseArgs(): string {
  let output = ''
  for (let index = 2; index < process.argv.length; index++) {
    const arg = process.argv[index]
    if (arg === '--help' || arg === '-h') usage()
    if (arg === '--output' && process.argv[index + 1]) output = path.resolve(process.argv[++index])
    else throw new Error(`未知参数或缺少值: ${arg}`)
  }
  if (!output) {
    const stamp = new Date().toISOString().replace(/[-:TZ]/g, '').replace(/\.\d{3}$/, '')
    output = path.join(repoRoot, 'backups', `drama-mill-${stamp}`)
  }
  return output
}

async function main(): Promise<void> {
  const output = parseArgs()
  const targets = fileTargets()
  for (const target of targets) {
    if (isWithin(output, target.path) || output === target.path) {
      throw new Error('备份目录不能位于存储或工作区内部')
    }
  }
  const parent = path.dirname(output)
  fs.mkdirSync(parent, { recursive: true })
  if (fs.existsSync(output)) throw new Error(`备份目录已存在: ${output}`)
  const temp = fs.mkdtempSync(path.join(parent, '.drama-mill-backup-'))
  fs.chmodSync(temp, 0o700)
  try {
    const config = resolveDatabaseConfig()
    const databaseFile = path.join(temp, 'database.sql')
    dumpDatabase(config, databaseFile)
    const files = []
    for (const target of targets) {
      const relative = path.join('files', `${target.key}.tar.gz`)
      const archive = path.join(temp, relative)
      fs.mkdirSync(path.dirname(archive), { recursive: true })
      createFileArchive(target, archive)
      fs.chmodSync(archive, 0o600)
      files.push({
        key: target.key,
        source: target.source,
        basename: target.basename,
        file: relative,
        sha256: await sha256File(archive),
      })
    }
    fs.chmodSync(databaseFile, 0o600)
    const manifest = {
      version: 1,
      createdAt: new Date().toISOString(),
      database: { name: config.database, file: 'database.sql', sha256: await sha256File(databaseFile) },
      files,
    }
    fs.writeFileSync(path.join(temp, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 })
    fs.renameSync(temp, output)
    console.log(`[backup] 备份完成: ${output}`)
    console.log('[backup] 备份含数据库与文件数据，请按运维权限妥善保管')
  } catch (error) {
    fs.rmSync(temp, { recursive: true, force: true })
    throw error
  }
}

main().catch((error) => {
  console.error(`[backup][ERROR] ${(error as Error).message}`)
  process.exitCode = 1
})
