/*
 * U5 非媒体任务隔离结构锁定：启动终结、媒体白名单恢复、watchdog 与 retry 守卫。
 */
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

test('媒体 TaskType 保持 image/video，非媒体类型集中登记', () => {
  const shared = read('src/services/generation-shared.ts')
  assert.match(shared, /export type TaskType = 'image' \| 'video'/)
  const nonmedia = read('src/services/task-recovery-nonmedia.ts')
  assert.match(nonmedia, /\['translate', 'remake', 'tts'\]/)
  assert.match(nonmedia, /export function isMediaTaskType/)
  assert.match(nonmedia, /export function assertMediaTaskType/)
  assert.match(nonmedia, /TASK_INTERRUPTED/)
  assert.doesNotMatch(nonmedia, /createTask\(/)
})

test('启动恢复先终结非媒体任务，再只查询 image/video', () => {
  const src = read('src/services/generation-recovery.ts')
  assert.match(src, /await failInterruptedNonMediaTasks\(\)/)
  assert.match(src, /inArray\(schema\.sysTask\.type, \['image', 'video'\]\)/)
  assert.ok(src.indexOf('failInterruptedNonMediaTasks()') < src.indexOf("eq(schema.sysTask.status, 'processing')"))
})

test('历史探测与通用 retry 均拒绝非媒体任务', () => {
  const src = read('src/services/generation-recovery.ts')
  assert.equal((src.match(/assertMediaTaskType\(record\.type\)/g) || []).length, 2)
  assert.match(src, /非媒体任务只能通过出海\/配音专用入口重试|assertMediaTaskType/)
})

test('失败自动重提 SQL 显式限定媒体类型', () => {
  const src = read('src/services/generation-watchdog-queries.ts')
  assert.match(src, /inArray\(schema\.sysTask\.type, \['image', 'video'\]\)/)
  assert.match(src, /eq\(schema\.sysTask\.status, 'failed'\)/)
})
