/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

// U4 剪映 5.x/6+ 草稿装配与 ZIP  central directory 回读；服务器绝对路径不得进入 JSON。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { parseEditConfig } from '../src/services/edit-types.ts'
import { buildPlacement } from '../src/services/edit-timeline.ts'
import { buildJianyingDraft } from '../src/services/jianying-draft.ts'
import { cleanupJianyingZip, createJianyingZip } from '../src/services/jianying-zip.ts'
import { draftFileName } from '../src/services/jianying-template.ts'

const clip = (storyboardId, overrides = {}) => ({
  storyboard_id: storyboardId, enabled: true, trim_in_ms: 0, trim_out_ms: null, speed: 1,
  volume: 1, volume_end: 1, fade_in_ms: 0, fade_out_ms: 0,
  transition_to_next: 'none', transition_ms: 0, ...overrides,
})

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-u4-draft-'))
  const video1 = path.join(dir, 'shot-1.mp4')
  const video2 = path.join(dir, 'shot-2.mp4')
  const audio = path.join(dir, 'dub-11.wav')
  fs.writeFileSync(video1, 'video-one')
  fs.writeFileSync(video2, 'video-two')
  fs.writeFileSync(audio, 'audio-one')
  const config = parseEditConfig({
    name: '测试工程', subtitle_enabled: true, dub_enabled: true,
    clips: [clip(1, { transition_to_next: 'dissolve', transition_ms: 500 }), clip(2)],
  })
  const media = new Map([
    [1, { abs: video1, relativePath: 'static/videos/7/9/shot-1.mp4', durationMs: 2000, width: 320, height: 240, fps: 30, hasAudio: true, ready: true }],
    [2, { abs: video2, relativePath: 'static/videos/7/9/shot-2.mp4', durationMs: 1500, width: 640, height: 360, fps: 30, hasAudio: false, ready: true }],
  ])
  const { placement } = buildPlacement(config, media)
  const baseCue = {
    storyboardId: 1, seq: 1, text: '重叠字幕', audioPath: 'static/audio/7/9/dub-11.wav',
    audioAbs: audio, audioDurationUs: 2_000_000, audioSourceOffsetUs: 0,
    sourceStartUs: 0, sourceEndUs: 800_000, speed: 1, truncated: false,
  }
  const cues = [
    { ...baseCue, id: 11, startUs: 0, endUs: 800_000 },
    { ...baseCue, id: 12, seq: 2, startUs: 400_000, endUs: 1_200_000, sourceStartUs: 400_000, audioSourceOffsetUs: 400_000 },
  ]
  return {
    dir,
    project: {
      config, media, placement, cues, storyboards: [], warnings: [], addedStoryboardIds: [],
      removedStoryboardIds: [], skippedStoryboardIds: [], disabledStoryboardIds: [],
    },
  }
}

function assertNonOverlapping(track) {
  const segments = [...track.segments].sort((a, b) => a.target_timerange.start - b.target_timerange.start)
  for (let i = 1; i < segments.length; i++) {
    const previous = segments[i - 1].target_timerange
    const current = segments[i].target_timerange
    assert.ok(previous.start + previous.duration <= current.start)
  }
}

test('5.x/6+ 共用 placement、字幕/配音分轨、转场引用与本机素材路径', () => {
  const { dir, project } = fixture()
  try {
    for (const version of [5, 6]) {
      const draftName = 'U4-测试- 草稿'
      const draftRoot = '/Users/test/JianyingPro/Composer'
      const bundle = buildJianyingDraft(project, { version, draftRoot, draftName })
      const { json, meta } = bundle
      assert.equal(bundle.jsonName, draftFileName(version))
      assert.equal(json.name, draftName)
      assert.equal(json.id, meta.draft_id)
      assert.equal(json.duration, 3_500_000)
      assert.equal(meta.tm_duration, 3_500_000)
      assert.deepEqual(json.canvas_config, version === 6
        ? { background: null, height: 360, ratio: 'original', width: 640 }
        : { height: 360, ratio: 'original', width: 640 })
      assert.equal(json.platform.app_version, version === 5 ? '5.9.0' : '6.0.0')
      assert.equal(json.platform.os, 'mac')
      assert.equal(json.last_modified_platform.app_version, json.platform.app_version)
      assert.equal(json.app_version, undefined)
      assert.equal(bundle.companions.length, 0)
      assert.deepEqual(json.tracks.map(t => t.type), ['video', 'text', 'text', 'audio', 'audio'])
      const videoTrack = json.tracks.find(t => t.type === 'video')
      assert.deepEqual(videoTrack.segments.map(s => s.target_timerange), [
        { start: 0, duration: 2_000_000 }, { start: 2_000_000, duration: 1_500_000 },
      ])
      assert.equal(videoTrack.segments[0].speed, 1)
      assert.equal(videoTrack.segments[0].source_timerange.duration, 2_000_000)
      const transitionId = videoTrack.segments[0].extra_material_refs.at(-1)
      assert.equal(json.materials.transitions.length, 1)
      assert.equal(json.materials.transitions[0].id, transitionId)
      assert.equal(json.materials.transitions[0].duration, 500_000)
      assert.equal(json.materials.videos.length, 2)
      assert.equal(json.materials.texts.length, 2)
      assert.equal(json.materials.audios.length, 2)
      assert.equal(new Set(bundle.assets.map(a => a.abs)).size, 3)
      for (const track of json.tracks) assertNonOverlapping(track)
      const serialized = JSON.stringify({ json, meta })
      assert.ok(serialized.includes(`${draftRoot}/${draftName}/assets/shot-1.mp4`))
      assert.ok(!serialized.includes(dir))
      assert.ok(!serialized.includes(videoPath(project, 1)))
      assert.ok(!serialized.includes(videoPath(project, 2)))
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

function videoPath(project, storyboardId) {
  return project.media.get(storyboardId).abs
}

test('CapCut 6+ 写新版 platform、完整材料分类与 Timelines 伴随文件', async () => {
  const { dir, project } = fixture()
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-u4-capcut-'))
  let zip
  try {
    const draftRoot = '/Users/test/Movies/CapCut/User Data/Projects/com.lveditor.draft'
    const bundle = buildJianyingDraft(project, { version: 6, draftRoot, draftName: 'U4-CapCut' })
    const { json, meta } = bundle
    assert.deepEqual(json.platform, {
      os: 'mac', os_version: '', app_id: 359289, app_version: '9.9.0', app_source: 'cc',
      device_id: '', hard_disk_id: '', mac_address: '',
    })
    assert.deepEqual(json.last_modified_platform, json.platform)
    assert.equal(json.new_version, '195.0.0')
    assert.equal(json.render_index_track_mode_on, true)
    assert.equal(json.draft_type, 'video')
    assert.equal(json.is_drop_frame_timecode, false)
    assert.equal(json.config.voice_change_sync, false)
    assert.equal(json.canvas_config.background, null)
    assert.equal(json.materials.placeholder_infos.length, 0)
    assert.equal(json.materials.video_radius.length, 0)
    assert.equal(json.materials.masks, undefined)
    assert.equal(meta.draft_cover, 'draft_cover.jpg')
    assert.ok(meta.draft_timeline_materials_size_ > 0)
    assert.equal(meta.tm_duration, 3_500_000)

    zip = await createJianyingZip(bundle, tempRoot)
    const entries = readZip(fs.readFileSync(zip.zipPath))
    const timelinePath = `U4-CapCut/Timelines/${json.id}/draft_info.json`
    for (const name of [
      'U4-CapCut/draft_info.json', 'U4-CapCut/draft_meta_info.json', timelinePath,
      'U4-CapCut/Timelines/project.json', 'U4-CapCut/timeline_layout.json',
      `U4-CapCut/Timelines/${json.id}/attachment_editing.json`,
      `U4-CapCut/Timelines/${json.id}/attachment_pc_common.json`,
      `U4-CapCut/Timelines/${json.id}/common_attachment/attachment_id_mapping.json`,
      `U4-CapCut/Timelines/${json.id}/common_attachment/attachment_pc_timeline.json`,
      `U4-CapCut/Timelines/${json.id}/common_attachment/attachment_action_scene.json`,
      `U4-CapCut/Timelines/${json.id}/common_attachment/attachment_gen_ai_info.json`,
      `U4-CapCut/Timelines/${json.id}/common_attachment/attachment_script_video.json`,
      'U4-CapCut/assets/shot-1.mp4', 'U4-CapCut/assets/shot-2.mp4', 'U4-CapCut/assets/dub-11.wav',
    ]) assert.ok(entries.has(name), `ZIP 缺少 ${name}`)
    const timeline = JSON.parse(entries.get(timelinePath).toString('utf8'))
    const timelineProject = JSON.parse(entries.get('U4-CapCut/Timelines/project.json').toString('utf8'))
    assert.deepEqual(timeline, json)
    assert.equal(timelineProject.main_timeline_id, json.id)
    assert.equal(timelineProject.timelines[0].id, json.id)
    const mapping = JSON.parse(entries.get(`U4-CapCut/Timelines/${json.id}/common_attachment/attachment_id_mapping.json`).toString('utf8'))
    assert.equal(mapping.id_mapping.mapping.length, 6)
    assert.equal(mapping.id_mapping.next_index, 1006)
    const actionScene = JSON.parse(entries.get(`U4-CapCut/Timelines/${json.id}/common_attachment/attachment_action_scene.json`).toString('utf8'))
    const genAi = JSON.parse(entries.get(`U4-CapCut/Timelines/${json.id}/common_attachment/attachment_gen_ai_info.json`).toString('utf8'))
    const scriptVideo = JSON.parse(entries.get(`U4-CapCut/Timelines/${json.id}/common_attachment/attachment_script_video.json`).toString('utf8'))
    assert.deepEqual(actionScene.action_scene, { removed_segments: [], segment_infos: [] })
    assert.equal(genAi.gen_ai.version, '1.0.0')
    assert.equal(genAi.gen_ai.cc_agent_info.request_cnt, 0)
    assert.equal(scriptVideo.script_video.attachment_valid, false)
    assert.ok(!JSON.stringify(bundle.companions).includes(dir))
  } finally {
    if (zip) cleanupJianyingZip(zip.tempDir)
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(tempRoot, { recursive: true, force: true })
  }
})

test('流式 ZIP 根目录、JSON、meta 与素材字节可回读，清理后不留临时目录', async () => {
  const { dir, project } = fixture()
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-u4-zip-'))
  let zip
  try {
    const bundle = buildJianyingDraft(project, {
      version: 5, draftRoot: '/Users/test/JianyingPro/Composer', draftName: 'U4-ZIP',
    })
    zip = await createJianyingZip(bundle, tempRoot)
    const entries = readZip(fs.readFileSync(zip.zipPath))
    assert.deepEqual([...entries.keys()].sort(), [
      'U4-ZIP/assets/dub-11.wav', 'U4-ZIP/assets/shot-1.mp4', 'U4-ZIP/assets/shot-2.mp4',
      'U4-ZIP/draft_content.json', 'U4-ZIP/draft_meta_info.json',
    ].sort())
    const json = JSON.parse(entries.get('U4-ZIP/draft_content.json').toString('utf8'))
    const meta = JSON.parse(entries.get('U4-ZIP/draft_meta_info.json').toString('utf8'))
    assert.equal(json.id, meta.draft_id)
    assert.equal(entries.get('U4-ZIP/assets/shot-1.mp4').toString('utf8'), 'video-one')
    assert.equal(entries.get('U4-ZIP/assets/dub-11.wav').toString('utf8'), 'audio-one')
    assert.equal(zip.zipName, 'U4-ZIP-剪映v5.zip')
    assert.ok(zip.size > 0)
  } finally {
    if (zip) cleanupJianyingZip(zip.tempDir)
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(tempRoot, { recursive: true, force: true })
  }
  assert.equal(fs.existsSync(zip.tempDir), false)
})

/** 小型 ZIP 回读器：只解本次 archiver 生成的非 ZIP64 条目，避免测试再引入解压依赖。 */
function readZip(buffer) {
  let eocd = buffer.length - 22
  while (eocd >= 0 && buffer.readUInt32LE(eocd) !== 0x06054b50) eocd--
  assert.ok(eocd >= 0, 'ZIP EOCD 缺失')
  const count = buffer.readUInt16LE(eocd + 10)
  let offset = buffer.readUInt32LE(eocd + 16)
  const entries = new Map()
  for (let i = 0; i < count; i++) {
    assert.equal(buffer.readUInt32LE(offset), 0x02014b50)
    const method = buffer.readUInt16LE(offset + 10)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString('utf8')
    const dataOffset = localOffset + 30 + buffer.readUInt16LE(localOffset + 26) + buffer.readUInt16LE(localOffset + 28)
    const compressed = buffer.subarray(dataOffset, dataOffset + compressedSize)
    entries.set(name, method === 8 ? inflateRawSync(compressed) : compressed)
    offset += 46 + nameLength + extraLength + commentLength
  }
  return entries
}
