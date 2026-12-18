// 视频模型时长能力单一来源（adapters/video-duration.ts）— 行为 + 结构测试
// 设计约定：单个分镜头的生成时长与模型单次生成能力保持一致——
// happywan 2-45 秒（2026-12 实测契约）/ wan3.0 2-30 / happyhorse 3-15 / 其余 2-15；
// 分镜时长原样透传，仅在超出模型区间时收敛到边界；前端 useVideoDurationRange.ts 镜像本表
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { getVideoDurationRange, normalizeVideoDuration } = await import('../src/services/adapters/video-duration.js')

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

test('模型族 → 单次生成时长区间（网关 symbol/ 前缀先剥离）', () => {
  assert.deepEqual(getVideoDurationRange('happywan'), { min: 2, max: 45 })
  assert.deepEqual(getVideoDurationRange('qwen/happywan'), { min: 2, max: 45 })
  assert.deepEqual(getVideoDurationRange('wan3.0-video'), { min: 2, max: 30 })
  assert.deepEqual(getVideoDurationRange('qwen/wan3.0-video-prime'), { min: 2, max: 30 })
  assert.deepEqual(getVideoDurationRange('happyhorse-1.1-i2v'), { min: 3, max: 15 })
  // wan2.7 / wan2.6 旧格式与未知模型兜底 2-15
  assert.deepEqual(getVideoDurationRange('wan2.7-t2v'), { min: 2, max: 15 })
  assert.deepEqual(getVideoDurationRange(''), { min: 2, max: 15 })
  assert.deepEqual(getVideoDurationRange(null), { min: 2, max: 15 })
})

test('时长规范化：区间内透传、超区间收敛边界、缺省 5 秒、取整', () => {
  // happywan：45 秒分镜不被旧 15/30 秒上限截断（本次升级核心诉求）
  assert.equal(normalizeVideoDuration(45, 'happywan'), 45)
  assert.equal(normalizeVideoDuration(20, 'happywan'), 20)
  assert.equal(normalizeVideoDuration(60, 'happywan'), 45)
  assert.equal(normalizeVideoDuration(1, 'happywan'), 2)
  assert.equal(normalizeVideoDuration(7.6, 'happywan'), 8)
  assert.equal(normalizeVideoDuration(null, 'happywan'), 5)
  assert.equal(normalizeVideoDuration(undefined, 'happywan'), 5)
  assert.equal(normalizeVideoDuration(Number.NaN, 'happywan'), 5)
  // 其余模型族区间不变
  assert.equal(normalizeVideoDuration(40, 'wan3.0-video'), 30)
  assert.equal(normalizeVideoDuration(2, 'happyhorse-1.1-t2v'), 3)
  assert.equal(normalizeVideoDuration(20, 'wan2.7-t2v'), 15)
})

test('适配器时长钳制委托单一来源，平台校验上限 = happywan 单次上限 45 秒', () => {
  const ds = read('src/services/adapters/dashscope-video.ts')
  assert.match(ds, /import \{ normalizeVideoDuration \} from '\.\/video-duration'/)
  assert.match(ds, /return normalizeVideoDuration\(duration, model\)/)
  // 旧的内联三元钳制（happyhorse ? 3 : 2 + 固定 max）必须移除，避免双处定义漂移
  assert.doesNotMatch(ds, /const min = model && isHappyHorseVideoModel/)
  const validation = read('src/services/open-api-validation.ts')
  assert.match(validation, /duration < 1 \|\| duration > 45/)
  const openapi = read('src/routes/open/v1/openapi.ts')
  assert.match(openapi, /maximum: 45/)
})

test('前端镜像表与后端单一来源同值（修改必须双侧同步）', () => {
  const extract = (src) => [...src.matchAll(/return \{ min: (\d+), max: (\d+) \}/g)].map(m => [Number(m[1]), Number(m[2])])
  const backend = extract(read('src/services/adapters/video-duration.ts'))
  const mirror = extract(readFileSync(new URL('../frontend/app/composables/episode/useVideoDurationRange.ts', root), 'utf8'))
  // 顺序即模型族判定顺序：happywan → wan3.0 → happyhorse → 兜底
  assert.deepEqual(backend, [[2, 45], [2, 30], [3, 15], [2, 15]])
  assert.deepEqual(mirror, backend)
})