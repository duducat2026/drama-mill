/*
 * U8 配额与预算：纯函数、输出估算与任务/非任务存储闸门结构锁定。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import {
  budgetWouldExceed, estimateImageStorageBytes, estimateOutputTokens,
  estimateTtsStorageBytes, estimateVideoStorageBytes, normalizeBytes, normalizeMoney,
  readWorkspaceReservation, storageWouldExceed, usagePercent, utcMonthWindow,
  writeWorkspaceReservation, WorkspaceUsageError,
} from '../src/utils/workspace-usage-math.ts'

const root = new URL('../', import.meta.url)
const read = file => readFileSync(new URL(file, root), 'utf8')

test('字节与金额归一化、配额阈值和百分比计算正确', () => {
  assert.equal(normalizeBytes(-10), 0)
  assert.equal(normalizeBytes(1.2), 2)
  assert.equal(normalizeBytes('bad'), 0)
  assert.equal(normalizeMoney(-1), 0)
  assert.equal(normalizeMoney(1.23456789), 1.234568)
  assert.equal(usagePercent(50, 100), 50)
  assert.equal(usagePercent(50, null), 0)
  assert.equal(storageWouldExceed(80, 15, 6, 100), true)
  assert.equal(storageWouldExceed(80, 15, 5, 100), false)
  assert.equal(storageWouldExceed(80, 15, 6, null), false)
  assert.equal(budgetWouldExceed(90, 5, 5.01, 100), true)
  assert.equal(budgetWouldExceed(90, 5, 5, 100), false)
  assert.equal(budgetWouldExceed(90, 5, 6, null), false)
  assert.equal(new WorkspaceUsageError('STORAGE_QUOTA_EXCEEDED', 'quota').status, 409)
})

test('月度预算使用 UTC 自然月并正确跨年', () => {
  assert.deepEqual(utcMonthWindow(new Date('2026-11-29T23:59:59Z')), {
    start: '2026-11-01T00:00:00.000Z', end: '2026-12-01T00:00:00.000Z', month: '2026-11',
  })
  assert.deepEqual(utcMonthWindow(new Date('2026-12-31T23:59:59Z')), {
    start: '2026-12-01T00:00:00.000Z', end: '2027-01-01T00:00:00.000Z', month: '2026-12',
  })
  assert.equal(utcMonthWindow(new Date('2026-02-01T00:30:00+08:00')).month, '2026-01')
})

test('任务预留标记可 round-trip、拒绝非法工作室且不修改原参数', () => {
  const original = { prompt: 'keep', nested: { value: 1 } }
  const reservation = {
    workspaceId: 7, storageBytes: 1024, costCny: 0.125,
    storageReleased: false, costReleased: true,
  }
  const params = writeWorkspaceReservation(original, reservation)
  assert.deepEqual(readWorkspaceReservation(params), reservation)
  assert.equal(original._workspaceReservation, undefined)
  assert.equal(readWorkspaceReservation({ _workspaceReservation: { workspaceId: 0 } }), null)
  assert.equal(readWorkspaceReservation({ _workspaceReservation: [] }), null)
})

test('图片、视频、TTS 与 token 估算产生非零保守增量', () => {
  assert.equal(estimateImageStorageBytes('100x100'), 768 * 1024)
  assert.equal(estimateVideoStorageBytes('1080p', 2), 2_000_000 + 512 * 1024)
  assert.equal(estimateTtsStorageBytes(10), 160)
  assert.equal(estimateOutputTokens(10), 15)
})

test('非任务输出按源文件大小、倍率和固定余量估算', async (t) => {
  const storage = mkdtempSync(path.join(tmpdir(), 'u8-output-estimate-'))
  t.after(() => rmSync(storage, { recursive: true, force: true }))
  process.env.STORAGE_PATH = storage
  mkdirSync(path.join(storage, 'videos'))
  writeFileSync(path.join(storage, 'videos', 'a.mp4'), Buffer.alloc(100))
  writeFileSync(path.join(storage, 'videos', 'b.mp4'), Buffer.alloc(200))
  mkdirSync(path.join(storage, 'videos', 'folder'))
  const { estimateStoredOutputBytes } = await import('../src/services/workspace-output.ts')
  assert.equal(estimateStoredOutputBytes(['static/videos/a.mp4', null, 'static/videos/b.mp4'], {
    multiplier: 1.5, overheadBytes: 50,
  }), 500)
  assert.throws(() => estimateStoredOutputBytes(['static/videos/missing.mp4']), /ENOENT/)
  assert.throws(() => estimateStoredOutputBytes(['static/videos/folder']), /不是普通文件/)
})

test('三个 sys_task 创建入口都经过统一任务预留', () => {
  for (const file of ['generation-queue.ts', 'nonmedia-task.ts', 'tts-generation.ts']) {
    const src = read(`src/services/${file}`)
    assert.match(src, /insert\(schema\.sysTask\)/, file)
    assert.match(src, /reserveTaskUsage\(/, file)
  }
  const budget = read('src/services/workspace-task-budget.ts')
  assert.ok(budget.indexOf('reserveWorkspaceStorage(') < budget.indexOf('reserveWorkspaceCost('))
  assert.match(budget, /inheritsRemakeReservation\(input\.params\)/)
  assert.ok(budget.indexOf("releaseTaskReservations(tx, record.id, 'all', 'failed')")
    < budget.indexOf('reserveTaskUsage(tx, attribution'))
})

test('配额与月度预算在 workspace 行锁内原子预留并按实际用量结算', () => {
  const quota = read('src/services/workspace-quota.ts')
  assert.match(quota, /\.for\('update'\)/)
  assert.match(quota, /storageReservedBytes: sql`GREATEST\(\$\{schema\.workspaces\.storageReservedBytes\} \+/)
  assert.match(quota, /storageReservedBytes: sql`GREATEST\(\$\{schema\.workspaces\.storageReservedBytes\} -/)
  assert.match(quota, /if \(allowOverQuota\) return/)
  assert.match(quota, /ensureWorkspaceCapacityFor\(/)
  assert.match(quota, /resolveWorkspaceAttribution\(input\)/)

  const costs = read('src/services/workspace-costs.ts')
  assert.match(costs, /COALESCE\(SUM\(\$\{schema\.usageRecords\.cost\}\), 0\)/)
  assert.match(costs, /gte\(schema\.usageRecords\.createdAt, window\.start\)/)
  assert.match(costs, /lt\(schema\.usageRecords\.createdAt, window\.end\)/)
  assert.match(costs, /monthlyCostReservedCny: sql`GREATEST\(\$\{schema\.workspaces\.monthlyCostReservedCny\} \+/)
  assert.match(costs, /budget != null && priceMissing/)
})

test('任务完成、失败和历史结果恢复只释放一次预留', () => {
  const reservations = read('src/services/workspace-reservations.ts')
  assert.match(reservations, /where\(eq\(schema\.sysTask\.id, taskId\)\)\.for\('update'\)/)
  assert.match(reservations, /!next\.storageReleased/)
  assert.match(reservations, /!next\.costReleased/)
  assert.match(reservations, /reservation\.workspaceId !== task\.workspaceId/)
  assert.ok(reservations.indexOf('await releaseLockedReservations(tx, task, selection)')
    < reservations.indexOf('await tx.update(schema.sysTask).set(updates)'))

  const poll = read('src/services/generation-poll.ts')
  assert.match(poll, /\{ allowOverQuota: true \}/)
  assert.match(poll, /transitionReservedTask\(id, 'processing'/)
  const helpers = read('src/services/generation-helpers.ts')
  assert.match(helpers, /finally \{\s*await releaseTaskReservationsById\(record\.id, 'cost'\)/)
  const recovery = read('src/services/generation-recovery.ts')
  assert.match(recovery, /历史结果已付费：仅恢复处理态取回结果，不重新预留预算或存储/)
  assert.match(recovery, /renewMediaTaskReservation\(record/)
  const runner = read('src/services/remake-runner.ts')
  assert.match(runner, /JSON\.stringify\(\{ \.\.\.existing, \.\.\.params \}\)/)
})

test('非任务持久化输出均先预检再写盘并在实际登记时复核', () => {
  const checks = [
    ['src/services/remake-frame.ts', 'ensureWorkspaceCapacityFor(', 'createRemakeFramePath('],
    ['src/services/subtitle-service.ts', 'ensureWorkspaceCapacityFor(', "fs.writeFileSync(path.join(dir, file)"],
    ['src/services/translate-srt.ts', 'ensureWorkspaceCapacityFor(', "fs.writeFileSync(path.join(dir, filename)"],
    ['src/routes/agent-chat.ts', 'ensureWorkspaceCapacityFor(', 'saveUploadedFile('],
    ['src/services/voice-service.ts', 'ensureWorkspaceCapacityFor(', 'fs.writeFileSync(srcAbs'],
    ['src/services/ffmpeg-merge.ts', 'ensureWorkspaceCapacityFor(', 'db.insert(schema.videoMerges)'],
    ['src/services/audio-mix.ts', 'ensureWorkspaceCapacityFor(', "buildAssetDir('merged'"],
    ['src/services/edit-render.ts', 'ensureWorkspaceCapacityFor(', 'db.insert(schema.videoMerges)'],
  ]
  for (const [file, before, after] of checks) {
    const src = read(file)
    assert.ok(src.indexOf(before) >= 0, `${file}: missing ${before}`)
    assert.ok(src.indexOf(before) < src.indexOf(after), `${file}: precheck must precede write`)
  }
  const upload = read('src/routes/upload.ts')
  assert.ok(upload.indexOf('ensureUploadCapacity(c, buffer.byteLength + 256 * 1024)')
    < upload.indexOf('saveUploadedFile(buffer'))
})

test('抽帧登记先于配置保存，替换旧帧时撤销媒体登记', () => {
  const src = read('src/services/remake-frame.ts')
  assert.ok(src.indexOf('registerMediaFile(output.relativePath') < src.indexOf('saveRemakeConfig('))
  assert.match(src, /markMediaDeleted\(previousFramePath\)/)
  assert.match(src, /resolveRemakeFrame\(scope, previousFramePath\)/)
  assert.match(src, /if \(registered\) await markMediaDeleted\(output\.relativePath\)/)
})

test('多文件媒体登记同事务回滚并清理未登记文件', () => {
  const src = read('src/services/media-registry.ts')
  assert.match(src, /if \(prepared\.active\) return prepared\.active/)
  const batch = src.slice(
    src.indexOf('export async function registerMediaFiles'),
    src.indexOf('export async function markMediaDeleted'),
  )
  assert.match(batch, /return await db\.transaction/)
  assert.match(batch, /for \(const item of prepared\)/)
  assert.doesNotMatch(batch, /registerMediaFile\(/)
  assert.match(batch, /cleanupUnregisteredMedia\(prepared\)/)
})
