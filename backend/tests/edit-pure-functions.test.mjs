/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

// U4 工程单/时间轴纯函数与真实 FFmpeg 混合转场回归；临时媒体只放系统临时目录。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  assertLocalDraftRoot, defaultEditConfig, parseEditConfig, parseStoredEditConfig,
  reconcileEditConfig, safeDraftName,
} from '../src/services/edit-types.ts'
import { assignOverlapTracks, buildLocalCues, buildPlacement, mapCueToClip } from '../src/services/edit-timeline.ts'
import { buildEditClipArgs, buildEditSoftSubtitleArgs, buildEditTimelineArgs } from '../src/services/edit-render-args.ts'
import { checkFfmpegSuite, runFfmpeg, runFfprobe } from '../src/utils/ffmpeg.ts'

const clip = (storyboardId, overrides = {}) => ({
  storyboard_id: storyboardId, enabled: true, trim_in_ms: 0, trim_out_ms: null, speed: 1,
  volume: 1, volume_end: 1, fade_in_ms: 0, fade_out_ms: 0,
  transition_to_next: 'none', transition_ms: 0, ...overrides,
})
const media = (id, durationMs, overrides = {}) => ({
  abs: `/tmp/shot-${id}.mp4`, relativePath: `static/videos/7/9/shot-${id}.mp4`, durationMs,
  width: 320, height: 240, fps: 30, hasAudio: true, ready: true, ...overrides,
})

test('默认工程按分镜补项；GET 对账增删，PUT 拒绝未知分镜', () => {
  const config = defaultEditConfig('  测试工程  ', [{ id: 1 }, { id: 2 }])
  assert.equal(config.name, '测试工程')
  assert.equal(config.subtitle_lang, 'source')
  assert.equal(config.dub_lang, 'source')
  assert.deepEqual(config.clips.map(c => c.storyboard_id), [1, 2])
  const reconciled = reconcileEditConfig(config, [{ id: 2 }, { id: 3 }], 'get')
  assert.deepEqual(reconciled.config.clips.map(c => c.storyboard_id), [2, 3])
  assert.deepEqual(reconciled.addedStoryboardIds, [3])
  assert.deepEqual(reconciled.removedStoryboardIds, [1])
  assert.throws(
    () => reconcileEditConfig(config, [{ id: 2 }, { id: 3 }], 'put'),
    err => err.status === 400 && /未知分镜/.test(err.message),
  )
})

test('配置校验拒绝重复 ID、非法 trim/转场；损坏旧 JSON 返回 409', () => {
  assert.throws(() => parseEditConfig({ clips: [clip(1), clip(1)] }), err => err.status === 400)
  assert.throws(() => parseEditConfig({ clips: [clip(1, { trim_in_ms: 100, trim_out_ms: 100 })] }), err => err.status === 400)
  assert.throws(() => parseEditConfig({ clips: [clip(1, { transition_to_next: 'dissolve', transition_ms: 0 })] }), err => err.status === 400)
  assert.throws(() => parseStoredEditConfig('{bad json'), err => err.status === 409)
})

test('编辑配置归一化目标语言，null/缺省保持源轨道', () => {
  const config = parseEditConfig({ subtitle_lang: ' EN ', dub_lang: null })
  assert.equal(config.subtitle_lang, 'en')
  assert.equal(config.dub_lang, 'source')
  assert.equal(parseEditConfig({ subtitle_lang: 'source' }).subtitle_lang, 'source')
  assert.throws(() => parseEditConfig({ subtitle_lang: 'fr' }), err => err.status === 400)
})

test('placement 保持数组顺序、跳过禁用/缺素材镜头并夹紧转场', () => {
  const config = parseEditConfig({
    name: '序列', clips: [
      clip(1, { trim_in_ms: 500, trim_out_ms: 2500, speed: 2, transition_to_next: 'dissolve', transition_ms: 3000 }),
      clip(2, { enabled: false }),
      clip(3, { speed: 0.5 }), clip(4),
    ],
  })
  const result = buildPlacement(config, new Map([
    [1, media(1, 3000)], [2, media(2, 1000, { ready: false })], [3, media(3, 2000)],
    [4, media(4, 1000, { ready: false })],
  ]))
  assert.deepEqual(result.placement.map(p => p.storyboardId), [1, 3])
  assert.equal(result.placement[0].durationUs, 1_000_000)
  assert.equal(result.placement[0].transitionUs, 1_000_000)
  assert.equal(result.placement[1].startUs, 1_000_000)
  assert.equal(result.placement[1].durationUs, 4_000_000)
  assert.equal(result.placement[1].transitionToNext, 'none')
  assert.deepEqual(result.skippedStoryboardIds, [4])
  assert.ok(result.warnings.some(w => /转场时长已按相邻镜头夹紧/.test(w)))
  assert.throws(
    () => buildPlacement(parseEditConfig({ clips: [clip(1, { trim_out_ms: 4000 })] }), new Map([[1, media(1, 3000)]])),
    err => err.status === 400 && /trim/.test(err.message),
  )
  const emptyConfig = parseEditConfig({ clips: [clip(1)] })
  const missing = new Map([[1, media(1, 3000, { ready: false })]])
  const editable = buildPlacement(emptyConfig, missing, false)
  assert.deepEqual(editable.placement, [])
  assert.deepEqual(editable.skippedStoryboardIds, [1])
  assert.match(editable.warnings[0], /无可用视频/)
  assert.throws(() => buildPlacement(emptyConfig, missing, true), err => err.status === 400 && /没有可渲染镜头/.test(err.message))
})

test('镜内字幕先与 trim 求交再按速度映射，重叠片段贪心分轨', () => {
  const config = parseEditConfig({ clips: [clip(1, { trim_in_ms: 500, trim_out_ms: 2500, speed: 2 })] })
  const { placement } = buildPlacement(config, new Map([[1, media(1, 3000)]]))
  const local = buildLocalCues([
    { id: 1, storyboardId: 1, seq: 1, text: '第一句', audioPath: null, durationMs: 900 },
    { id: 2, storyboardId: 1, seq: 2, text: '第二句', audioPath: null, durationMs: 2000 },
  ], 3000)
  assert.deepEqual(local.map(c => [c.startMs, c.endMs]), [[0, 900], [980, 2980]])
  const mapped = mapCueToClip(placement[0], local[0])
  assert.equal(mapped.sourceStartUs, 500_000)
  assert.equal(mapped.sourceEndUs, 900_000)
  assert.equal(mapped.startUs, 0)
  assert.equal(mapped.endUs, 200_000)
  assert.equal(mapped.audioSourceOffsetUs, 500_000)
  assert.equal(mapped.truncated, true)
  const tracks = assignOverlapTracks([
    { id: 'a', startUs: 0, endUs: 1000 },
    { id: 'b', startUs: 500, endUs: 1500 },
    { id: 'c', startUs: 1000, endUs: 2000 },
  ])
  assert.deepEqual(tracks.map(x => [x.item.id, x.track]), [['a', 0], ['b', 1], ['c', 0]])
})

test('草稿目录与名称清洗同时覆盖输入值和回退值', () => {
  assert.equal(assertLocalDraftRoot('/Users/test/JianyingPro/Composer'), '/Users/test/JianyingPro/Composer')
  assert.equal(assertLocalDraftRoot('C:\\Users\\test\\JianyingPro'), 'C:\\Users\\test\\JianyingPro')
  assert.throws(() => assertLocalDraftRoot('relative/path'), err => err.status === 400)
  assert.throws(() => assertLocalDraftRoot('https://example.com/draft'), err => err.status === 400)
  assert.equal(safeDraftName('  剧本/第一集: 定稿...  ', 'fallback'), '剧本-第一集- 定稿')
  assert.equal(safeDraftName('', '../Bad:Name'), '..-Bad-Name')
  assert.equal(safeDraftName('...', ''), '剪辑工程')
  assert.equal(safeDraftName('x'.repeat(100), 'fallback').length, 80)
})

test('U4 软字幕参数消费工程目标语言', () => {
  const args = buildEditSoftSubtitleArgs('base.mp4', 'subs.srt', 'out.mp4', 'ja')
  assert.ok(args.includes('language=jpn'))
  assert.ok(buildEditSoftSubtitleArgs('base.mp4', 'subs.srt', 'out.mp4').includes('language=chi'))
})

test('FFmpeg 参数：混合边界只对有转场处使用 xfade，offset 不压缩', () => {
  const config = parseEditConfig({ clips: [
    clip(1, { transition_to_next: 'dissolve', transition_ms: 500 }),
    clip(2), clip(3, { transition_to_next: 'wipe_left', transition_ms: 500 }), clip(4),
  ] })
  const { placement } = buildPlacement(config, new Map([1, 2, 3, 4].map(id => [id, media(id, 2000)])))
  const args = buildEditTimelineArgs({ clips: ['a.mp4', 'b.mp4', 'c.mp4', 'd.mp4'], placement, outputAbs: 'out.mp4' })
  const graph = args[args.indexOf('-filter_complex') + 1]
  assert.equal((graph.match(/xfade=/g) || []).length, 2)
  assert.equal((graph.match(/concat=n=2:v=1:a=0/g) || []).length, 1)
  assert.match(graph, /xfade=transition=fade:duration=0\.500000:offset=2\.000000/)
  assert.match(graph, /xfade=transition=wipeleft:duration=0\.500000:offset=6\.000000/)
  assert.doesNotMatch(graph, /duration=0\.000000/)
  const single = buildEditClipArgs({
    clip: { ...placement[0], speed: 1.5 }, media: media(1, 2000), outputAbs: 'clip.mp4', width: 320, height: 240,
  })
  const filter = single[single.indexOf('-filter_complex') + 1]
  assert.match(filter, /atempo=1\.5/)
  assert.match(filter, /tpad=stop_mode=clone:stop_duration=0\.500000/)
})

test('真实 FFmpeg：变速、缺音轨、直切与两种转场混合后总时长不漂移', { timeout: 120_000 }, async t => {
  const suite = await checkFfmpegSuite()
  if (!suite.ffmpeg || !suite.ffprobe) { t.skip('ffmpeg/ffprobe 不可用'); return }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-u4-render-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  // 部分 CI runner 上静态二进制能过 -version 探测但 libx264/aac 实际编码失败（error -22），先冒烟探测
  try {
    await runFfmpeg(['-y', '-f', 'lavfi', '-i', 'color=c=black:s=320x240:r=30:d=0.2', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=0.2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path.join(dir, 'probe.mp4')])
  } catch {
    t.skip('当前环境 libx264/aac 编码不可用'); return
  }
  const sources = [0, 1, 2, 2].map(i => path.join(dir, `source-${i}.mp4`))
  await runFfmpeg(['-y', '-f', 'lavfi', '-i', 'color=c=red:s=320x240:r=30:d=2', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', sources[0]])
  await runFfmpeg(['-y', '-f', 'lavfi', '-i', 'color=c=green:s=320x240:r=30:d=1.5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', sources[1]])
  await runFfmpeg(['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:r=30:d=1', '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000:duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', sources[2]])
  const config = parseEditConfig({ clips: [
    clip(1, { volume: 0.8, volume_end: 0.4, fade_in_ms: 100, fade_out_ms: 100, transition_to_next: 'dissolve', transition_ms: 400 }),
    clip(2, { trim_in_ms: 250, trim_out_ms: 1500, speed: 1.5 }),
    clip(3, { speed: 0.5, transition_to_next: 'wipe_left', transition_ms: 200 }),
    clip(4),
  ] })
  const mediaMap = new Map([
    [1, media(1, 2000, { abs: sources[0] })],
    [2, media(2, 1500, { abs: sources[1], hasAudio: false })],
    [3, media(3, 1000, { abs: sources[2] })],
    [4, media(4, 1000, { abs: sources[3] })],
  ])
  const { placement } = buildPlacement(config, mediaMap)
  const clips = []
  for (let i = 0; i < placement.length; i++) {
    const output = path.join(dir, `clip-${i}.mp4`)
    await runFfmpeg(buildEditClipArgs({ clip: placement[i], media: mediaMap.get(placement[i].storyboardId), outputAbs: output, width: 320, height: 240 }))
    clips.push(output)
  }
  const output = path.join(dir, 'timeline.mp4')
  await runFfmpeg(buildEditTimelineArgs({ clips, placement, outputAbs: output }))
  const probe = JSON.parse(await runFfprobe(['-v', 'error', '-show_format', '-show_streams', '-of', 'json', output]))
  assert.ok(probe.streams.some(s => s.codec_type === 'video'))
  assert.ok(probe.streams.some(s => s.codec_type === 'audio'))
  assert.ok(Math.abs(Number(probe.format.duration) - 5.833333) < 0.15)
})
