/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

/**
 * 单文件行数守护（300 行红线）— 扫描后端源码/脚本与前端应用代码，超过阈值即非零退出。
 *
 * 用法:
 *   npx tsx scripts/check-file-lines.ts            # 校验（lint:lines）
 *   npx tsx scripts/check-file-lines.ts --update   # 重录 baseline（仅豁免存量，禁止新增超标）
 *
 * 规则:
 * - baseline（file-lines.baseline.json）记录豁免文件及其录入门槛行数：
 *   超标新文件一律报错；已豁免文件行数反弹超过 baseline 记录值同样报错（只减不增）
 * - baseline 中的失效条目（文件已删除/已达标）会提示清理
 */
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const LIMIT = 300
const here = path.dirname(fileURLToPath(import.meta.url))
const backendRoot = path.resolve(here, '..')
const repoRoot = path.resolve(backendRoot, '..')
const baselinePath = path.join(here, 'file-lines.baseline.json')

/** 扫描根：相对 backendRoot 或 repoRoot 的目录 + 纳入的扩展名 */
const SCAN_ROOTS: Array<{ dir: string; exts: string[] }> = [
  { dir: path.join(backendRoot, 'src'), exts: ['.ts'] },
  { dir: path.join(backendRoot, 'scripts'), exts: ['.ts'] },
  { dir: path.join(repoRoot, 'frontend', 'app'), exts: ['.ts', '.vue'] },
]

const SKIP_DIRS = new Set(['node_modules', '.nuxt', '.output', 'dist', '.git'])

function walk(dir: string, exts: string[], out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name), exts, out)
    } else if (exts.some((e) => entry.name.endsWith(e))) {
      out.push(path.join(dir, entry.name))
    }
  }
  return out
}

function countLines(file: string): number {
  const content = fs.readFileSync(file, 'utf8')
  if (!content) return 0
  return content.endsWith('\n') ? content.split('\n').length - 1 : content.split('\n').length
}

/** 仓库相对路径（跨扫描根统一 key，避免绝对路径入库） */
function relKey(file: string): string {
  return path.relative(repoRoot, file)
}

function loadBaseline(): Record<string, number> {
  if (!fs.existsSync(baselinePath)) return {}
  return JSON.parse(fs.readFileSync(baselinePath, 'utf8')) as Record<string, number>
}

function collect(): Map<string, number> {
  const counts = new Map<string, number>()
  for (const root of SCAN_ROOTS) {
    for (const file of walk(root.dir, root.exts)) {
      const n = countLines(file)
      if (n > LIMIT) counts.set(relKey(file), n)
    }
  }
  return counts
}

function update(): void {
  const counts = collect()
  const baseline = Object.fromEntries([...counts.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1))
  fs.writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`, 'utf8')
  console.log(`[file-lines] baseline 已重录：${counts.size} 个存量超标文件（阈值 ${LIMIT} 行）`)
}

function check(): number {
  const counts = collect()
  const baseline = loadBaseline()
  const violations: string[] = []

  for (const [key, lines] of counts) {
    const allowed = baseline[key]
    if (allowed === undefined) {
      violations.push(`${key}: ${lines} 行 > ${LIMIT}（新文件禁止超标，请拆分）`)
    } else if (lines > allowed) {
      violations.push(`${key}: ${lines} 行 > baseline 录入值 ${allowed}（豁免文件只减不增）`)
    }
  }
  const stale = Object.keys(baseline).filter((key) => !counts.has(key))
  if (stale.length) {
    console.log(`[file-lines] 提示：baseline 有 ${stale.length} 个失效条目可清理: ${stale.join(', ')}`)
  }
  if (violations.length) {
    console.error(`[file-lines] 失败 ${violations.length} 项（阈值 ${LIMIT} 行）:`)
    for (const v of violations) console.error(`  - ${v}`)
    return 1
  }
  console.log(`[file-lines] 通过：超标文件 ${counts.size} 个全部在 baseline 豁免内（只减不增）`)
  return 0
}

if (process.argv.includes('--update')) update()
else process.exit(check())
