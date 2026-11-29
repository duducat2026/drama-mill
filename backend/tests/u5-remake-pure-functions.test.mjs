/*
 * U5 简化重制纯函数：配置约束、提示词、费用快照、父任务参数与抽帧时间。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { frameExtractionSeekMs, frameSeekMs, normalizeFramePercent } from '../src/utils/frame-time.ts'
import {
  buildRemakePrompt, estimateSnapshotMatches, isTerminalRemakeTaskStatus,
  parseRemakeConfig, parseRemakeTaskParams,
} from '../src/services/remake-protocol.ts'
import { OverseasError } from '../src/services/overseas-errors.ts'

const config = {
  target_lang: 'en', style_value: 'korean_revenge', remake_mode: 'same_culture',
  localization: { wardrobe: false, hair: false, props: false },
  shots: [{ storyboard_id: 12, reference_mode: 'none', frame_percent: 50 }],
}

const cost = {
  provider: 'dashscope', model: 'wan-video', count: 2, seconds: 10,
  user_price: 1.2, list_price: 2, missing: false, billing_type: 'video',
}

test('重制配置默认同文化并归一化目标语言', () => {
  const parsed = parseRemakeConfig({ ...config, target_lang: ' EN ' })
  assert.equal(parsed.target_lang, 'en')
  assert.equal(parsed.remake_mode, 'same_culture')
  assert.deepEqual(parsed.localization, { wardrobe: false, hair: false, props: false })
  assert.equal(parsed.shots[0].frame_source_storyboard_id, null)
})

test('同文化版拒绝本地化开关，跨文化版允许显式开启', () => {
  assert.throws(() => parseRemakeConfig({
    ...config, localization: { wardrobe: true, hair: false, props: false },
  }), (err) => err instanceof OverseasError && err.code === 'INVALID_REMAKE_CONFIG')
  const parsed = parseRemakeConfig({
    ...config, remake_mode: 'cross_culture', localization: { wardrobe: true, hair: false, props: true },
  })
  assert.equal(parsed.localization.wardrobe, true)
  assert.equal(parsed.localization.props, true)
})

test('上一镜参考必须带不同源分镜，重复分镜直接拒绝', () => {
  assert.throws(() => parseRemakeConfig({
    ...config, shots: [{ storyboard_id: 12, reference_mode: 'previous', frame_source_storyboard_id: 12 }],
  }), /上一镜参考/)
  assert.throws(() => parseRemakeConfig({
    ...config, shots: [{ storyboard_id: 12 }, { storyboard_id: 12 }],
  }), /重复/)
})

test('提示词保留目标语对白、图片顺序与身份/种族硬约束', () => {
  const prompt = buildRemakePrompt({
    basePrompt: '雨夜追逐', dialogue: '小雨: Stop!', targetLang: 'en', stylePrompt: '电影质感',
    remakeMode: 'cross_culture', localization: { wardrobe: true, hair: false, props: false },
    references: [{ name: '当前镜原画面参考帧', path: 'static/images/2/3/u5-frames/4/a.jpg' }],
  })
  assert.match(prompt, /目标语言对白（en）：\n小雨: Stop!/)
  assert.match(prompt, /@图片1 当前镜原画面参考帧/)
  assert.match(prompt, /禁止换脸、换人种、身份替换或改变人物种族/)
  assert.match(prompt, /wardrobe=localize, hair=preserve, props=preserve/)
})

test('费用快照要求厂商、模型、镜数、时长与金额完全一致', () => {
  assert.equal(estimateSnapshotMatches({ ...cost }, cost), true)
  assert.equal(estimateSnapshotMatches({ ...cost, model: 'other' }, cost), false)
  assert.equal(estimateSnapshotMatches({ ...cost, count: 3 }, cost), false)
  assert.equal(estimateSnapshotMatches({ ...cost, seconds: 11 }, cost), false)
  assert.equal(estimateSnapshotMatches({ ...cost, user_price: 9 }, cost), false)
  assert.equal(estimateSnapshotMatches({ ...cost, missing: true }, cost), false)
})

test('父任务参数可往返解析且只保留配置、ID 与费用快照', () => {
  const params = {
    version: 1, config, stylePrompt: '电影质感', shotIds: [12, 13], childTaskIds: [21],
    nextIndex: 1, failures: [], generation: {
      configId: 7, model: 'wan-video', duration: 5, aspectRatio: '16:9', resolution: '720p',
    },
    costSnapshot: cost,
  }
  const parsed = parseRemakeTaskParams(JSON.stringify(params))
  assert.deepEqual(parsed.shotIds, [12, 13])
  assert.deepEqual(parsed.childTaskIds, [21])
  assert.equal(parsed.nextIndex, 1)
  assert.equal(parsed.generation.configId, 7)
  assert.equal(parsed.stylePrompt, '电影质感')
  assert.equal('dialogue' in parsed, false)
  assert.throws(() => parseRemakeTaskParams('{bad json'), /损坏/)
})

test('子任务终态只认 completed/failed', () => {
  assert.equal(isTerminalRemakeTaskStatus('completed'), true)
  assert.equal(isTerminalRemakeTaskStatus('failed'), true)
  assert.equal(isTerminalRemakeTaskStatus('processing'), false)
  assert.equal(isTerminalRemakeTaskStatus('cancelled'), false)
})

test('抽帧百分比归一化并在 EOF 前 1ms 夹取', () => {
  assert.equal(normalizeFramePercent(null), 50)
  assert.equal(normalizeFramePercent(120), 100)
  assert.equal(normalizeFramePercent(-10), 0)
  assert.equal(frameSeekMs(5000, 50), 2500)
  assert.equal(frameSeekMs(5000, 100), 4999)
  assert.equal(frameSeekMs(5000, 0), 0)
  assert.equal(frameExtractionSeekMs(5000, 100, 40), 4960)
  assert.equal(frameExtractionSeekMs(5000, 50, 40), 2500)
  assert.equal(frameExtractionSeekMs(5000, 100, 0), 4960)
  assert.throws(() => frameSeekMs(0, 50), /时长无效/)
})
