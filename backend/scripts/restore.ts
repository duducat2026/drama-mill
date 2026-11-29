/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */
import 'dotenv/config'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { resolveDatabaseConfig } from '../src/config/database.js'
import { extractFileArchive, fileTargets, sha256File, type FileTarget } from './backup-files.js'
import { dumpDatabase, restoreDatabase } from './mysql-cli.js'

interface ManifestFile {
  key: string
  source: string
  basename: string
  file: string
  sha256: string
}

interface Manifest {
  version: number
  database: { name: string; file: string; sha256: string }
  files: ManifestFile[]
}

interface PreparedFile {
  target: FileTarget
  archive: string
  extracted: string
  staging: string
}

interface SwappedFile extends PreparedFile {
  previous: string | null
}

function usage(): never {
  console.log('用法: npm run restore -- --from <备份目录> --yes [--database-only | --files-only]')
  process.exit(0)
}

function parseArgs(): { from: string; yes: boolean; databaseOnly: boolean; filesOnly: boolean } {
  let from = ''
  let yes = false
  let databaseOnly = false
  let filesOnly = false
  for (let index = 2; index < process.argv.length; index++) {
    const arg = process.argv[index]
    if (arg === '--help' || arg === '-h') usage()
    if (arg === '--from' && process.argv[index + 1]) from = path.resolve(process.argv[++index])
    else if (arg === '--yes') yes = true
    else if (arg === '--database-only') databaseOnly = true
    else if (arg === '--files-only') filesOnly = true
    else throw new Error(`未知参数或缺少值: ${arg}`)
  }
  if (!from || !yes) throw new Error('必须提供 --from <备份目录> 和 --yes 确认覆盖')
  if (databaseOnly && filesOnly) throw new Error('--database-only 与 --files-only 不能同时使用')
  return { from, yes, databaseOnly, filesOnly }
}

function safeFile(root: string, relative: unknown): string {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative) || relative.includes('\\')) {
    throw new Error('备份清单包含非法文件路径')
  }
  const parts = relative.split('/')
  if (parts.some((part) => !part || part === '.' || part === '..' || /[\x00-\x1f\x7f]/.test(part))) {
    throw new Error('备份清单包含非法文件路径')
  }
  root = path.resolve(root)
  const resolved = path.resolve(root, relative)
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) throw new Error('备份文件路径越界')
  const rootStat = fs.lstatSync(root)
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('备份目录必须是真实目录')
  let current = root
  for (let index = 0; index < parts.length; index++) {
    current = path.join(current, parts[index])
    const stat = fs.lstatSync(current)
    if (stat.isSymbolicLink()) throw new Error(`备份路径不能包含符号链接: ${relative}`)
    if (index < parts.length - 1 && !stat.isDirectory()) throw new Error(`备份路径父级不是目录: ${relative}`)
    if (index === parts.length - 1 && !stat.isFile()) throw new Error(`备份文件必须是普通文件: ${relative}`)
  }
  return resolved
}

function loadManifest(root: string): Manifest {
  const raw = JSON.parse(fs.readFileSync(safeFile(root, 'manifest.json'), 'utf8')) as Manifest
  if (raw.version !== 1 || !raw.database || !Array.isArray(raw.files)) throw new Error('不支持的备份清单格式')
  if (
    typeof raw.database.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(raw.database.sha256) ||
    typeof raw.database.name !== 'string'
  ) {
    throw new Error('备份数据库校验信息无效')
  }
  const keys = new Set<string>()
  const sources = new Set<string>()
  for (const file of raw.files) {
    if (
      !file || typeof file.key !== 'string' || !file.key || typeof file.source !== 'string' || !file.source ||
      typeof file.basename !== 'string' || typeof file.file !== 'string' || typeof file.sha256 !== 'string' ||
      keys.has(file.key) || sources.has(file.source) || !/^[a-f0-9]{64}$/i.test(file.sha256)
    ) {
      throw new Error('备份文件校验信息无效或来源重复')
    }
    keys.add(file.key)
    sources.add(file.source)
  }
  return raw
}

async function verify(root: string, relative: string, expected: string): Promise<string> {
  const file = safeFile(root, relative)
  if (await sha256File(file) !== expected.toLowerCase()) throw new Error(`备份文件校验失败: ${relative}`)
  return file
}

async function rollbackDatabase(config: ReturnType<typeof resolveDatabaseConfig>, dump: string): Promise<void> {
  try {
    restoreDatabase(config, dump)
  } catch (error) {
    console.error(`[restore][CRITICAL] 数据库自动回滚失败：${(error as Error).message}`)
    console.error(`[restore][CRITICAL] 请使用恢复前快照人工修复: ${dump}`)
  }
}

async function main(): Promise<void> {
  const options = parseArgs()
  const manifest = loadManifest(options.from)
  const config = resolveDatabaseConfig()
  if (manifest.database.name !== config.database) {
    throw new Error(`备份数据库名 ${manifest.database.name} 与当前 ${config.database} 不一致`)
  }
  const databaseFile = await verify(options.from, manifest.database.file, manifest.database.sha256)
  const currentTargets = fileTargets()
  const prepared: PreparedFile[] = []
  const swapped: SwappedFile[] = []

  if (!options.databaseOnly) {
    try {
      for (const file of manifest.files) {
        const target = currentTargets.find((entry) => entry.source === file.source)
        if (!target) throw new Error(`当前环境缺少备份来源 ${file.source}，请恢复原存储配置后重试`)
        const archive = await verify(options.from, file.file, file.sha256)
        const parent = path.dirname(target.path)
        fs.mkdirSync(parent, { recursive: true })
        const staging = fs.mkdtempSync(path.join(parent, '.drama-mill-restore-'))
        let extracted: string
        try {
          extracted = extractFileArchive(archive, file.basename, staging)
        } catch (error) {
          fs.rmSync(staging, { recursive: true, force: true })
          throw error
        }
        prepared.push({ target, archive, extracted, staging })
      }
    } catch (error) {
      for (const item of prepared) fs.rmSync(item.staging, { recursive: true, force: true })
      throw error
    }
  }

  let rollbackDir = ''
  let databaseDump = ''
  let databaseChanged = false
  try {
    if (!options.filesOnly) {
      rollbackDir = fs.mkdtempSync(path.join(os.tmpdir(), `drama-mill-rollback-${new Date().toISOString().replace(/[-:TZ]/g, '')}-`))
      fs.chmodSync(rollbackDir, 0o700)
      databaseDump = path.join(rollbackDir, 'database-before-restore.sql')
      dumpDatabase(config, databaseDump)
      fs.chmodSync(databaseDump, 0o600)
      databaseChanged = true
      restoreDatabase(config, databaseFile)
    }
    for (const item of prepared) {
      const target = item.target
      if (fs.existsSync(target.path)) {
        const stat = fs.lstatSync(target.path)
        if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`恢复目标不是真实目录: ${target.path}`)
      }
      const previous = fs.existsSync(target.path)
        ? `${target.path}.before-restore-${Date.now()}-${randomUUID().slice(0, 8)}`
        : null
      if (previous) fs.renameSync(target.path, previous)
      swapped.push({ ...item, previous })
      fs.renameSync(item.extracted, target.path)
    }
  } catch (error) {
    for (const item of swapped.reverse()) {
      try {
        if (fs.existsSync(item.target.path)) fs.rmSync(item.target.path, { recursive: true, force: true })
        if (item.previous && fs.existsSync(item.previous)) fs.renameSync(item.previous, item.target.path)
      } catch (rollbackError) {
        console.error(`[restore][CRITICAL] 文件自动回滚失败：${(rollbackError as Error).message}`)
        console.error(`[restore][CRITICAL] 请检查目录: ${item.target.path}`)
      }
    }
    if (databaseChanged) await rollbackDatabase(config, databaseDump)
    throw error
  } finally {
    for (const item of prepared) fs.rmSync(item.staging, { recursive: true, force: true })
    if (rollbackDir && !databaseChanged) fs.rmSync(rollbackDir, { recursive: true, force: true })
  }

  console.log('[restore] 恢复完成')
  if (databaseChanged) console.log(`[restore] 恢复前数据库快照: ${databaseDump}`)
  for (const item of swapped) if (item.previous) console.log(`[restore] 原文件目录: ${item.previous}`)
}

main().catch((error) => {
  console.error(`[restore][ERROR] ${(error as Error).message}`)
  process.exitCode = 1
})
