import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

// 300 行红线守护：check-file-lines.ts 必须存在、阈值锁定、baseline 只减不增语义在位
const script = readFileSync(new URL('../scripts/check-file-lines.ts', import.meta.url), 'utf8')
const baseline = JSON.parse(readFileSync(new URL('../scripts/file-lines.baseline.json', import.meta.url), 'utf8'))
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

test('lint:lines npm script points to the guard', () => {
  assert.equal(pkg.scripts['lint:lines'], 'tsx scripts/check-file-lines.ts')
})

test('threshold is locked at 300 lines', () => {
  assert.match(script, /const LIMIT = 300/)
})

test('scans backend src, backend scripts and frontend app', () => {
  assert.match(script, /path\.join\(backendRoot, 'src'\)/)
  assert.match(script, /path\.join\(backendRoot, 'scripts'\)/)
  assert.match(script, /path\.join\(repoRoot, 'frontend', 'app'\)/)
})

test('baseline entries only shrink: re-growth beyond recorded size fails', () => {
  assert.match(script, /lines > allowed/)
  assert.match(script, /只减不增/)
})

test('baseline currently exempts at most 2 known schema files', () => {
  const keys = Object.keys(baseline).sort()
  // 只减不增：豁免集合允许收缩（schema-config 已回落 300 行内被移除），不得新增
  const ALLOWED = ['backend/src/db/mysql-schema-platform.ts', 'backend/src/db/schema-config.ts']
  assert.deepEqual(keys, keys.filter((k) => ALLOWED.includes(k)))
  // 豁免文件行数必须与 baseline 记录一致口径（数值只允许变小）
  for (const [key, allowed] of Object.entries(baseline)) {
    const file = new URL(`../../${key}`, import.meta.url)
    const lines = readFileSync(file, 'utf8').split('\n').length
    assert.ok(lines <= allowed + 1, `${key} 实际 ${lines} 行超过 baseline 豁免 ${allowed}`)
  }
})
