// 分镜生成时长与模型单次生成能力对齐（useVideoDurationRange）— 行为 + 结构测试
// 后端单一来源 adapters/video-duration.ts，前端镜像表同值；超区间收敛到边界（切换模型/切换分镜/手动输入）
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { stripTypeScriptTypes } from 'node:module'
import { ref, computed, watch, nextTick } from 'vue'

const frontendRoot = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, frontendRoot), 'utf8')

// TS composable 剥类型后交由 VM 执行（computed/watch 为 Nuxt 自动导入，VM 内显式注入）
const body = stripTypeScriptTypes(read('app/composables/episode/useVideoDurationRange.ts'), { mode: 'strip' })
  .replace(/^import [^\n]*$/gm, '')
  .replace(/^export function /gm, 'function ')
const { videoDurationRange, useVideoDurationRange } = runInNewContext(
  `(() => { ${body}; return { videoDurationRange, useVideoDurationRange } })()`,
  { ref, computed, watch },
)

// 与 useEpisodeModelSelection 同语义的最小门面：bareModelName 剥复合键前缀、configModels 取配置模型数组
function mount({ model = '', configs = [], locked = null, duration = 10 } = {}) {
  const wb = {
    videoModel: ref(model),
    videoConfigs: ref(configs),
    lockedVideoConfigId: ref(locked),
    videoDuration: ref(duration),
    bareModelName: key => { if (!key) return ''; const i = key.indexOf('/'); return i >= 0 ? key.slice(i + 1) : key },
    configModels: cfg => { const raw = cfg?.model; if (!raw) return []; return Array.isArray(raw) ? raw.filter(Boolean) : [raw] },
  }
  return { wb, ...useVideoDurationRange(wb) }
}

// VM 内创建的对象原型跨 realm，deepStrictEqual 会误报：展开归一后再比
const plain = o => ({ ...o })

test('镜像表：happywan 2-45 / wan3.0 2-30 / happyhorse 3-15 / 兜底 2-15（含 symbol/ 前缀剥离）', () => {
  assert.deepEqual(plain(videoDurationRange('happywan')), { min: 2, max: 45 })
  assert.deepEqual(plain(videoDurationRange('token-plan/happywan')), { min: 2, max: 45 })
  assert.deepEqual(plain(videoDurationRange('qwen/wan3.0-video')), { min: 2, max: 30 })
  assert.deepEqual(plain(videoDurationRange('happyhorse-1.1-r2v')), { min: 3, max: 15 })
  assert.deepEqual(plain(videoDurationRange('wan2.7-i2v')), { min: 2, max: 15 })
  assert.deepEqual(plain(videoDurationRange('')), { min: 2, max: 15 })
  assert.deepEqual(plain(videoDurationRange(null)), { min: 2, max: 15 })
})

test('显式选择模型：45 秒分镜透传，超区间立即收敛到边界', () => {
  const s = mount({ model: 'token-plan/happywan', duration: 45 })
  assert.equal(s.effectiveVideoModel.value, 'happywan')
  assert.deepEqual(plain(s.videoDurationRange.value), { min: 2, max: 45 })
  assert.equal(s.wb.videoDuration.value, 45)
  // 挂载即钳制（immediate）：100 → 45、1 → 2
  assert.equal(mount({ model: 'happywan', duration: 100 }).wb.videoDuration.value, 45)
  assert.equal(mount({ model: 'happywan', duration: 1 }).wb.videoDuration.value, 2)
})

test('切换模型后时长收敛到新区间边界（happywan 45 → wan3.0 30 → happyhorse 15）', async () => {
  const s = mount({ model: 'happywan', duration: 45 })
  s.wb.videoModel.value = 'wan3.0-video'
  await nextTick()
  assert.equal(s.wb.videoDuration.value, 30)
  s.wb.videoModel.value = 'happyhorse-1.1-t2v'
  await nextTick()
  assert.equal(s.wb.videoDuration.value, 15)
  // 区间内手动输入不被改写
  s.wb.videoDuration.value = 8
  await nextTick()
  assert.equal(s.wb.videoDuration.value, 8)
})

test('未显式选择：生效模型 = 集锁定配置首模型 → 最高优先级启用配置首模型（与后端选路一致）', async () => {
  const configs = [
    { id: 1, is_active: true, priority: 100, model: ['wan3.0-video'] },
    { id: 2, is_active: true, priority: 205, model: ['happywan', 'wan3.0-video'] },
    { id: 3, is_active: false, priority: 999, model: ['happyhorse-1.1-t2v'] },
  ]
  const s = mount({ configs, duration: 40 })
  assert.equal(s.effectiveVideoModel.value, 'happywan')
  assert.equal(s.wb.videoDuration.value, 40)
  // 集锁定到低优先级配置：切到 wan3.0-video，40 秒收敛 30
  s.wb.lockedVideoConfigId.value = 1
  await nextTick()
  assert.equal(s.effectiveVideoModel.value, 'wan3.0-video')
  assert.equal(s.wb.videoDuration.value, 30)
  // 无任何配置：兜底区间 2-15
  const empty = mount({ duration: 20 })
  assert.equal(empty.effectiveVideoModel.value, '')
  assert.equal(empty.wb.videoDuration.value, 15)
})

test('镜像表与后端单一来源同值；VideoSide 动态绑定区间；门面挂载钳制 composable', () => {
  const extract = (src) => [...src.matchAll(/return \{ min: (\d+), max: (\d+) \}/g)].map(m => [Number(m[1]), Number(m[2])])
  const backend = extract(readFileSync(new URL('../backend/src/services/adapters/video-duration.ts', frontendRoot), 'utf8'))
  const mirror = extract(read('app/composables/episode/useVideoDurationRange.ts'))
  assert.deepEqual(backend, [[2, 45], [2, 30], [3, 15], [2, 15]])
  assert.deepEqual(mirror, backend)

  const side = read('app/views/drama/episode/panels/VideoSide.vue')
  assert.match(side, /v-model\.number="videoDuration" type="number" :min="videoDurationRange\.min" :max="videoDurationRange\.max"/)
  assert.match(side, /\{\{ videoDurationRange\.min \}\}-\{\{ videoDurationRange\.max \}\}/)
  assert.match(side, /videoDuration, videoDurationRange,/)
  const facade = read('app/composables/episode/useEpisodeWorkbench.ts')
  assert.match(facade, /import \{ useVideoDurationRange \} from '\.\/useVideoDurationRange'/)
  assert.match(facade, /Object\.assign\(wb, useVideoDurationRange\(wb\)\)/)
})