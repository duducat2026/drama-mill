/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** 剪映物料/片段构造；字段形态参考 pyJianYingDraft（Apache-2.0），按本项目模型重写。 */
import { randomUUID } from 'node:crypto'
import type { EditCue, EditMedia, EditPlacementClip } from './edit-types.js'
import { JIANYING_TRANSITIONS } from './jianying-template.js'

const id = () => randomUUID().replace(/-/g, '')
const range = (start: number, duration: number) => ({ start, duration })

function speedMaterial(speed: number) {
  return { curve_speed: null, id: id(), mode: 0, speed, type: 'speed' }
}

function keyframes(property: string, values: [number, number][]) {
  const unique = [...new Map(values.map(([time, value]) => [time, value])).entries()].sort((a, b) => a[0] - b[0])
  return {
    id: id(), material_id: '', property_type: property,
    keyframe_list: unique.map(([time_offset, value]) => ({
      curveType: 'Line', graphID: '', id: id(), time_offset, values: [value],
      left_control: { x: 0, y: 0 }, right_control: { x: 0, y: 0 },
    })),
  }
}

function segmentBase(materialId: string, target: { start: number; duration: number }, speedId: string, trackIndex: number) {
  return {
    enable_adjust: true, enable_color_correct_adjust: false, enable_color_curves: true,
    enable_color_match_adjust: false, enable_color_wheels: true, enable_lut: true,
    enable_smart_color_adjust: false, id: id(), last_nonzero_volume: 1, material_id: materialId,
    render_index: 10000 + trackIndex, reverse: false, target_timerange: target,
    track_attribute: 0, track_render_index: trackIndex, visible: true,
    common_keyframes: [], keyframe_refs: [], extra_material_refs: [speedId], is_tone_modify: false,
  }
}

function audioFade(fadeInUs: number, fadeOutUs: number) {
  return { id: id(), fade_in_duration: fadeInUs, fade_out_duration: fadeOutUs, fade_type: 0, type: 'audio_fade' }
}

export function buildVideoSegment(input: {
  clip: EditPlacementClip
  media: EditMedia
  localPath: string
  assetName: string
  trackIndex?: number
}) {
  const { clip, media } = input
  const materialId = id()
  const speed = speedMaterial(clip.speed)
  const refs = [speed.id]
  const commonKeyframes: any[] = []
  const alpha: [number, number][] = []
  if (clip.fadeInUs > 0) alpha.push([0, 0], [clip.fadeInUs, 1])
  if (clip.fadeOutUs > 0) alpha.push([clip.durationUs - clip.fadeOutUs, 1], [clip.durationUs, 0])
  if (alpha.length) commonKeyframes.push(keyframes('KFTypeAlpha', alpha))
  commonKeyframes.push(keyframes('KFTypeVolume', [[0, clip.volume], [clip.durationUs, clip.volumeEnd]]))

  let fade: ReturnType<typeof audioFade> | undefined
  if (clip.fadeInUs || clip.fadeOutUs) {
    fade = audioFade(clip.fadeInUs, clip.fadeOutUs)
    refs.push(fade.id)
  }
  let transition: Record<string, any> | undefined
  if (clip.transitionToNext !== 'none') {
    const meta = JIANYING_TRANSITIONS[clip.transitionToNext]
    transition = {
      category_id: '', category_name: '', duration: clip.transitionUs,
      effect_id: meta.effectId, id: id(), is_overlap: meta.overlap,
      name: meta.name, platform: 'all', resource_id: meta.resourceId, type: 'transition',
    }
    refs.push(transition.id)
  }

  const material = {
    audio_fade: null, category_id: '', category_name: 'local', check_flag: 63487,
    crop: { upper_left_x: 0, upper_left_y: 0, upper_right_x: 1, upper_right_y: 0, lower_left_x: 0, lower_left_y: 1, lower_right_x: 1, lower_right_y: 1 },
    crop_ratio: 'free', crop_scale: 1, duration: media.durationMs * 1000,
    height: media.height, id: materialId, local_material_id: '', material_id: materialId,
    material_name: input.assetName, media_path: '', path: input.localPath, type: 'video', width: media.width,
  }
  const segment = {
    ...segmentBase(materialId, range(clip.startUs, clip.durationUs), speed.id, input.trackIndex || 0),
    common_keyframes: commonKeyframes,
    source_timerange: range(clip.sourceInUs, clip.sourceOutUs - clip.sourceInUs),
    speed: clip.speed, volume: clip.volume, extra_material_refs: refs,
    clip: { alpha: 1, flip: { horizontal: false, vertical: false }, rotation: 0, scale: { x: 1, y: 1 }, transform: { x: 0, y: 0 } },
    uniform_scale: { on: true, value: 1 }, hdr_settings: { intensity: 1, mode: 1, nits: 1000 },
  }
  return { material, segment, speed, fade, transition }
}

export function buildAudioSegment(input: {
  cue: EditCue
  localPath: string
  assetName: string
  trackIndex: number
}) {
  const materialId = id()
  const speed = speedMaterial(input.cue.speed)
  const material = {
    app_id: 0, category_id: '', category_name: 'local', check_flag: 3,
    copyright_limit_type: 'none', duration: input.cue.audioDurationUs, effect_id: '', formula_id: '',
    id: materialId, local_material_id: materialId, music_id: materialId, name: input.assetName,
    path: input.localPath, source_platform: 0, type: 'extract_music', wave_points: [],
  }
  const segment = {
    ...segmentBase(materialId, range(input.cue.startUs, input.cue.endUs - input.cue.startUs), speed.id, input.trackIndex),
    source_timerange: range(input.cue.audioSourceOffsetUs, input.cue.sourceEndUs - input.cue.sourceStartUs),
    speed: input.cue.speed, volume: 1, clip: null, hdr_settings: null,
  }
  return { material, segment, speed }
}

export function buildTextSegment(input: { cue: EditCue; trackIndex: number }) {
  const materialId = id()
  const speed = speedMaterial(1)
  const content = JSON.stringify({
    styles: [{
      fill: { alpha: 1, content: { render_type: 'solid', solid: { alpha: 1, color: [1, 1, 1] } } },
      range: [0, [...input.cue.text].length], size: 8, bold: false, italic: false, underline: false,
      strokes: [{ content: { solid: { alpha: 1, color: [0, 0, 0] } }, width: 0.08 }],
    }],
    text: input.cue.text,
  })
  const material = {
    id: materialId, content, typesetting: 0, alignment: 1, letter_spacing: 0, line_spacing: 0.02,
    line_feed: 1, line_max_width: 0.82, force_apply_line_max_width: false, check_flag: 15,
    type: 'text', global_alpha: 1,
  }
  const segment = {
    ...segmentBase(materialId, range(input.cue.startUs, input.cue.endUs - input.cue.startUs), speed.id, input.trackIndex),
    source_timerange: null, speed: 1, volume: 1,
    clip: { alpha: 1, flip: { horizontal: false, vertical: false }, rotation: 0, scale: { x: 1, y: 1 }, transform: { x: 0, y: -0.8 - input.trackIndex * 0.12 } },
    uniform_scale: { on: true, value: 1 },
  }
  return { material, segment, speed }
}

export function buildTrack(type: 'video' | 'audio' | 'text', segments: any[], index = 0) {
  return { attribute: 0, flag: 0, id: id(), segments, type, render_index: index + 1, track_render_index: index }
}
