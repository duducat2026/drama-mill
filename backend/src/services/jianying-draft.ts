/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** 将同一 resolved snapshot 装配为剪映 5.x/6+ 草稿；服务器绝对路径只留在内部素材清单。 */
import fs from 'node:fs'
import type { ResolvedEditProject } from './edit-project.js'
import { editAssetName } from './edit-assets.js'
import { assignOverlapTracks } from './edit-timeline.js'
import {
  createJianyingBase, createJianyingCompanions, createJianyingMeta, draftFileName,
  isCapCutDraftRoot, type JianyingVersion,
} from './jianying-template.js'
import { buildAudioSegment, buildTextSegment, buildTrack, buildVideoSegment } from './jianying-segments.js'

export interface JianyingDraftAsset {
  abs: string
  name: string
}

export interface JianyingDraftBundle {
  version: JianyingVersion
  draftName: string
  draftRoot: string
  zipName: string
  jsonName: string
  json: Record<string, any>
  meta: Record<string, any>
  assets: JianyingDraftAsset[]
  companions: { name: string; content: string }[]
}

export function buildJianyingDraft(
  project: ResolvedEditProject,
  input: { version: JianyingVersion; draftRoot: string; draftName: string },
): JianyingDraftBundle {
  const width = Math.max(...project.placement.map(p => project.media.get(p.storyboardId)!.width))
  const height = Math.max(...project.placement.map(p => project.media.get(p.storyboardId)!.height))
  const durationUs = project.placement[project.placement.length - 1].endUs
  const draftName = input.draftName
  const json = createJianyingBase({ version: input.version, name: draftName, width, height, durationUs, draftRoot: input.draftRoot })
  const meta = createJianyingMeta(draftName, input.draftRoot, durationUs, input.version)
  json.id = meta.draft_id
  const materials = json.materials
  const tracks: any[] = []
  const assets: JianyingDraftAsset[] = []
  const registered = new Map<string, string>()
  const localPath = (name: string) => `${input.draftRoot}/${draftName}/assets/${name}`

  function register(abs: string, name: string): string {
    if (!registered.has(abs)) {
      try {
        if (!fs.statSync(abs).isFile()) throw new Error('not a file')
      } catch {
        throw new Error(`草稿素材不可用：${name}`)
      }
      registered.set(abs, name)
      assets.push({ abs, name })
    }
    return registered.get(abs)!
  }

  const videoSegments: any[] = []
  for (const clip of project.placement) {
    const media = project.media.get(clip.storyboardId)!
    const assetName = register(media.abs, editAssetName(media.relativePath, `shot-${clip.storyboardId}`))
    const built = buildVideoSegment({
      clip, media, assetName, localPath: localPath(assetName),
    })
    materials.videos.push(built.material)
    materials.speeds.push(built.speed)
    if (built.fade) materials.audio_fades.push(built.fade)
    if (built.transition) materials.transitions.push(built.transition)
    videoSegments.push(built.segment)
  }
  tracks.push(buildTrack('video', videoSegments))

  if (project.config.subtitle_enabled) {
    const grouped = new Map<number, any[]>()
    for (const { item: cue, track } of assignOverlapTracks(project.cues)) {
      const built = buildTextSegment({ cue, trackIndex: track })
      materials.texts.push(built.material)
      materials.speeds.push(built.speed)
      grouped.set(track, [...(grouped.get(track) || []), built.segment])
    }
    for (const [track, segments] of [...grouped].sort((a, b) => a[0] - b[0])) {
      tracks.push(buildTrack('text', segments, track))
    }
  }

  if (project.config.dub_enabled) {
    const grouped = new Map<number, any[]>()
    const usable = project.cues.filter(c => c.audioAbs && c.audioPath)
    for (const { item: cue, track } of assignOverlapTracks(usable)) {
      const assetName = register(cue.audioAbs!, editAssetName(cue.audioPath!, `dub-${cue.id}`))
      const built = buildAudioSegment({ cue, assetName, localPath: localPath(assetName), trackIndex: track })
      materials.audios.push(built.material)
      materials.speeds.push(built.speed)
      grouped.set(track, [...(grouped.get(track) || []), built.segment])
    }
    for (const [track, segments] of [...grouped].sort((a, b) => a[0] - b[0])) {
      tracks.push(buildTrack('audio', segments, track))
    }
  }

  json.tracks = tracks
  json.duration = durationUs
  meta.tm_duration = durationUs
  if (input.version === 6) {
    meta.draft_timeline_materials_size_ = assets.reduce((total, asset) => total + fs.statSync(asset.abs).size, 0)
  }
  const companions = input.version === 6 && isCapCutDraftRoot(input.draftRoot)
    ? createJianyingCompanions(json, draftName)
    : []
  return {
    version: input.version,
    draftName,
    draftRoot: input.draftRoot,
    zipName: `${draftName}-剪映v${input.version}.zip`,
    jsonName: draftFileName(input.version),
    json,
    meta,
    assets,
    companions,
  }
}
