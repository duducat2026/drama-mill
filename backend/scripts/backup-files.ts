/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { resolveStorageLayout } from '../src/config/runtime-env.js'

export interface FileTarget {
  key: string
  source: string
  path: string
  basename: string
}

export function isWithin(child: string, parent: string): boolean {
  const relative = path.relative(parent, child)
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

/** 去掉被父目录覆盖的重复分类，保持存储根、工作区与额外外置目录完整。 */
export function fileTargets(env: NodeJS.ProcessEnv = process.env): FileTarget[] {
  const layout = resolveStorageLayout(env)
  const configured = [
    { source: 'STORAGE_PATH', path: layout.root },
    { source: 'ASSET_PATH', path: path.resolve(env.ASSET_PATH || path.join(layout.root, 'images')) },
    { source: 'VIDEO_PATH', path: path.resolve(env.VIDEO_PATH || path.join(layout.root, 'videos')) },
    { source: 'MERGED_PATH', path: path.resolve(env.MERGED_PATH || path.join(layout.root, 'merged')) },
    { source: 'UPLOAD_PATH', path: path.resolve(env.UPLOAD_PATH || path.join(layout.root, 'uploads')) },
    { source: 'AUDIO_PATH', path: path.resolve(env.AUDIO_PATH || path.join(layout.root, 'audio')) },
    { source: 'TEMP_PATH', path: path.resolve(env.TEMP_PATH || path.join(layout.root, 'temp')) },
    { source: 'WORKSPACE_PATH', path: layout.workspace },
  ]
  const unique = configured.filter((entry, index) => configured.findIndex((other) => other.path === entry.path) === index)
  const topLevel = unique.filter((entry) => !unique.some((other) => other.path !== entry.path && isWithin(entry.path, other.path)))
  let extra = 0
  return topLevel.map((entry) => {
    const key = entry.path === layout.root ? 'storage' : entry.path === layout.workspace ? 'workspace' : `extra-${extra++}`
    if (entry.path === path.parse(entry.path).root) throw new Error(`拒绝备份文件系统根目录：${entry.path}`)
    return { key, source: entry.source, path: entry.path, basename: path.basename(entry.path) }
  })
}

export function assertSafeTree(root: string): void {
  const stat = fs.lstatSync(root)
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`备份目录必须是真实目录：${root}`)
  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (/[\x00-\x1f\x7f]/.test(entry.name)) throw new Error(`文件名包含控制字符：${path.join(dir, entry.name)}`)
      const full = path.join(dir, entry.name)
      if (entry.isSymbolicLink()) throw new Error(`备份内容不能包含符号链接：${full}`)
      if (entry.isDirectory()) walk(full)
      else if (!entry.isFile()) throw new Error(`备份内容不能包含特殊文件：${full}`)
    }
  }
  walk(root)
}

export async function sha256File(file: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

function runTar(args: string[]): void {
  const result = spawnSync('tar', args, { stdio: 'inherit' })
  if (result.error) throw new Error(`无法执行 tar：${result.error.message}`)
  if (result.status !== 0) throw new Error(`tar 执行失败（退出码 ${result.status ?? 'unknown'}）`)
}

export function assertSafeBasename(value: string): void {
  if (!value || value === '.' || value === '..' || value.includes('/') || value.includes('\\') || /[\x00-\x1f\x7f]/.test(value)) {
    throw new Error('备份目录名不安全')
  }
}

export function createFileArchive(target: FileTarget, output: string): void {
  assertSafeTree(target.path)
  assertSafeBasename(target.basename)
  runTar(['-czf', output, '-C', path.dirname(target.path), '--', target.basename])
  validateFileArchive(output, target.basename)
}

function archiveLines(archive: string, verbose: boolean): string[] {
  const args = verbose ? ['-tvzf', archive] : ['-tzf', archive]
  const output = execFileSync('tar', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8' } })
  return output.split('\n').filter(Boolean)
}

/** 拒绝绝对路径、路径穿越、链接和特殊文件，降低不可信备份包提取风险。 */
export function validateFileArchive(archive: string, expectedBasename: string): void {
  assertSafeBasename(expectedBasename)
  const names = archiveLines(archive, false)
  const details = archiveLines(archive, true)
  if (names.length === 0 || names.length !== details.length) throw new Error('备份归档清单无法可靠解析')
  names.forEach((name, index) => {
    const normalized = name.endsWith('/') ? name.slice(0, -1) : name
    const parts = normalized.split('/')
    if (path.isAbsolute(name) || name.includes('\\') || parts.some((part) => !part || part === '.' || part === '..')) {
      throw new Error(`备份归档包含不安全路径：${name}`)
    }
    if (parts[0] !== expectedBasename) throw new Error(`备份归档根目录不匹配：${name}`)
    if (!['-', 'd'].includes(details[index][0])) throw new Error(`备份归档包含链接或特殊文件：${name}`)
  })
}

export function extractFileArchive(archive: string, basename: string, destination: string): string {
  validateFileArchive(archive, basename)
  runTar(['-xzf', archive, '-C', destination, '--no-same-owner'])
  const extracted = path.join(destination, basename)
  assertSafeTree(extracted)
  return extracted
}
