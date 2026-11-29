/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U4 工程读写与媒体解析；路由只传已归属的 episode/drama/user。 */
import { and, asc, eq, isNull } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { runFfprobe } from '../utils/ffmpeg.js'
import { resolveEditAsset } from './edit-assets.js'
import {
  defaultEditConfig, parseEditConfig, parseStoredEditConfig, reconcileEditConfig,
  EditError, type EditConfig, type EditCue, type EditMedia, type EditPlacementClip,
} from './edit-types.js'
import { buildLocalCues, buildPlacement, mapCueToClip, type EditSubtitleInput } from './edit-timeline.js'
import { resolveLanguageTrack, type LanguageTimelineCue } from './language-track.js'

type Episode = Pick<typeof schema.episodes.$inferSelect,
  'id' | 'dramaId' | 'episodeNumber' | 'title' | 'videoUrl' | 'updatedAt' | 'editConfigJson'>
type Drama = typeof schema.dramas.$inferSelect

export interface ResolvedEditProject {
  config: EditConfig
  storyboards: typeof schema.storyboards.$inferSelect[]
  media: Map<number, EditMedia>
  placement: EditPlacementClip[]
  cues: EditCue[]
  warnings: string[]
  addedStoryboardIds: number[]
  removedStoryboardIds: number[]
  skippedStoryboardIds: number[]
  disabledStoryboardIds: number[]
}

function parseFps(value: unknown): number {
  const [num, den] = String(value || '0').split('/').map(Number)
  return den ? num / den : Number(num) || 30
}

async function probeMedia(abs: string, relativePath: string): Promise<EditMedia> {
  const out = await runFfprobe(['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', abs])
  const meta = JSON.parse(out) as { streams?: any[]; format?: { duration?: string } }
  const video = (meta.streams || []).find(s => s.codec_type === 'video')
  const audio = (meta.streams || []).find(s => s.codec_type === 'audio')
  const durationMs = Math.round(Number(meta.format?.duration || video?.duration || 0) * 1000)
  if (!video || !Number.isFinite(durationMs) || durationMs <= 0) throw new Error('视频缺少可读取的视频轨或时长')
  return {
    abs,
    relativePath,
    durationMs,
    width: Number(video.width) || 1920,
    height: Number(video.height) || 1080,
    fps: parseFps(video.avg_frame_rate || video.r_frame_rate),
    hasAudio: Boolean(audio),
    ready: true,
  }
}

function missingMedia(durationMs: number, error: string): EditMedia {
  return { abs: '', relativePath: '', durationMs, width: 0, height: 0, fps: 30, hasAudio: false, ready: false, error }
}

async function probeAudioDuration(abs: string): Promise<number> {
  const out = await runFfprobe(['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', abs])
  const meta = JSON.parse(out) as { streams?: any[]; format?: { duration?: string } }
  const audio = (meta.streams || []).find(s => s.codec_type === 'audio')
  const durationUs = Math.round(Number(meta.format?.duration || audio?.duration || 0) * 1_000_000)
  if (!audio || !Number.isFinite(durationUs) || durationUs <= 0) throw new Error('配音缺少可读取的音频轨或时长')
  return durationUs
}

function asStrictAssetError(err: unknown, label: string): EditError {
  if (err instanceof EditError) return err
  return new EditError(400, `${label}不可读，请检查素材文件是否损坏`)
}

async function loadStoryboards(episodeId: number) {
  return db.select().from(schema.storyboards)
    .where(and(eq(schema.storyboards.episodeId, episodeId), isNull(schema.storyboards.deletedAt)))
    .orderBy(asc(schema.storyboards.storyboardNumber), asc(schema.storyboards.id))
}

async function loadSubtitleInputs(episodeId: number): Promise<EditSubtitleInput[]> {
  const rows = await db.select({
    id: schema.subtitles.id,
    episodeId: schema.subtitles.episodeId,
    storyboardId: schema.subtitles.storyboardId,
    seq: schema.subtitles.seq,
    speaker: schema.subtitles.speaker,
    speakerKind: schema.subtitles.speakerKind,
    text: schema.subtitles.text,
    audioPath: schema.subtitles.audioPath,
    durationMs: schema.subtitles.durationMs,
  }).from(schema.subtitles)
    .where(and(eq(schema.subtitles.episodeId, episodeId), eq(schema.subtitles.status, 'completed'), isNull(schema.subtitles.deletedAt)))
    .orderBy(asc(schema.subtitles.storyboardId), asc(schema.subtitles.seq))
  return rows
}

/** 同一 resolved snapshot 供 GET、MP4、草稿共用；strictAssets 用于写产物前拒绝缺失/越界素材。 */
export async function resolveEditProject(
  ep: Episode,
  drama: Drama,
  userId: number,
  strictAssets = false,
): Promise<ResolvedEditProject> {
  const [storyboards, subtitleRows] = await Promise.all([loadStoryboards(ep.id), loadSubtitleInputs(ep.id)])
  const fallbackName = `${drama.title} · 第 ${ep.episodeNumber} 集`
  const baseConfig = ep.editConfigJson == null
    ? defaultEditConfig(fallbackName, storyboards)
    : parseStoredEditConfig(ep.editConfigJson)
  const reconciled = reconcileEditConfig(baseConfig, storyboards, 'get')
  const config = reconciled.config
  const media = new Map<number, EditMedia>()

  for (const sb of storyboards) {
    const relativePath = sb.videoUrl || sb.composedVideoUrl
    const enabled = config.clips.find(c => c.storyboard_id === sb.id)?.enabled
    if (!relativePath || (strictAssets && !enabled)) {
      if (strictAssets && enabled) throw new EditError(400, `分镜 ${sb.id} 尚未生成视频`)
      media.set(sb.id, missingMedia(Math.round((sb.duration || 0) * 1000), '尚未生成视频'))
      continue
    }
    try {
      const asset = resolveEditAsset(relativePath, userId, ep.dramaId, 'video')
      media.set(sb.id, await probeMedia(asset.abs, asset.relativePath))
    } catch (err) {
      if (strictAssets) throw asStrictAssetError(err, `分镜 ${sb.id} 的视频素材`)
      media.set(sb.id, missingMedia(Math.round((sb.duration || 0) * 1000), (err as Error).message))
    }
  }

  const timeline = buildPlacement(config, media, strictAssets)
  const warnings = [...timeline.warnings]
  const byStoryboard = new Map<number, EditSubtitleInput[]>()
  for (const row of subtitleRows) byStoryboard.set(row.storyboardId, [...(byStoryboard.get(row.storyboardId) || []), row])
  const localByStoryboard = new Map<number, ReturnType<typeof buildLocalCues>>()
  const languageCues: LanguageTimelineCue[] = []
  for (const clip of timeline.placement) {
    const info = media.get(clip.storyboardId)!
    const localCues = buildLocalCues(byStoryboard.get(clip.storyboardId) || [], info.durationMs)
    localByStoryboard.set(clip.storyboardId, localCues)
    for (const local of localCues) {
      languageCues.push({
        seq: local.row.seq, startMs: local.startMs, endMs: local.endMs, text: local.row.text,
        sourceSubtitleId: local.row.id, storyboardId: local.row.storyboardId, sourceSeq: local.row.seq,
      })
    }
  }
  const resolvedLanguageCues = await resolveLanguageTrack(languageCues, subtitleRows, {
    episodeId: ep.id, dramaId: ep.dramaId, userId,
    subtitleLang: config.subtitle_lang, dubLang: config.dub_lang,
  })
  const languageById = new Map(resolvedLanguageCues.map(cue => [cue.sourceSubtitleId!, cue]))
  const cues: EditCue[] = []

  for (const clip of timeline.placement) {
    const localCues = localByStoryboard.get(clip.storyboardId) || []
    for (const local of localCues) {
      const mapped = mapCueToClip(clip, local)
      if (!mapped) continue
      const languageCue = languageById.get(local.row.id)!
      const audioPath = languageCue?.audioPath ?? local.row.audioPath
      let audioAbs: string | null = null
      let audioDurationUs = Math.max(mapped.sourceEndUs - mapped.sourceStartUs, (languageCue?.audioDurationMs ?? local.row.durationMs ?? 0) * 1000)
      if (config.dub_enabled && audioPath) {
        try {
          const asset = resolveEditAsset(audioPath, userId, ep.dramaId, 'audio')
          audioDurationUs = await probeAudioDuration(asset.abs)
          if (mapped.audioSourceOffsetUs + mapped.sourceEndUs - mapped.sourceStartUs > audioDurationUs) {
            throw new EditError(400, '字幕所需区间超出配音文件时长')
          }
          audioAbs = asset.abs
        } catch (err) {
          if (strictAssets) throw asStrictAssetError(err, `分镜 ${clip.storyboardId} 的配音素材`)
          warnings.push(`分镜 ${clip.storyboardId} 的配音素材不可用，已跳过该旁白`)
        }
      }
      cues.push({
        id: local.row.id,
        sourceSubtitleId: local.row.id,
        storyboardId: clip.storyboardId,
        seq: local.row.seq,
        text: languageCue?.text ?? local.row.text,
        ...mapped,
        audioPath,
        audioAbs,
        audioDurationUs,
        speed: clip.speed,
      })
    }
  }

  if (config.subtitle_enabled && !cues.length) warnings.push('字幕已开启，但当前工程没有可用字幕行')
  if (config.dub_enabled && !cues.some(c => c.audioAbs)) warnings.push('配音已开启，但当前工程没有可用旁白文件')
  return {
    config,
    storyboards,
    media,
    placement: timeline.placement,
    cues,
    warnings,
    addedStoryboardIds: reconciled.addedStoryboardIds,
    removedStoryboardIds: reconciled.removedStoryboardIds,
    skippedStoryboardIds: timeline.skippedStoryboardIds,
    disabledStoryboardIds: config.clips.filter(c => !c.enabled).map(c => c.storyboard_id),
  }
}

export async function readEditProject(ep: Episode, drama: Drama, userId: number) {
  const resolved = await resolveEditProject(ep, drama, userId, false)
  return projectResponse(resolved, ep.updatedAt)
}

export async function saveEditProject(ep: Episode, drama: Drama, userId: number, input: unknown, reset = false) {
  const storyboards = await loadStoryboards(ep.id)
  const fallbackName = `${drama.title} · 第 ${ep.episodeNumber} 集`
  const resetRequested = reset || Boolean((input as { reset?: boolean })?.reset)
  const next = resetRequested ? defaultEditConfig(fallbackName, storyboards) : parseEditConfig(input)
  const previous = resetRequested || ep.editConfigJson == null
    ? defaultEditConfig(fallbackName, storyboards)
    : parseStoredEditConfig(ep.editConfigJson)
  const reconciled = reconcileEditConfig(previous, storyboards, 'put')
  const config = parseEditConfig({ ...next, clips: next.clips.length ? next.clips : reconciled.config.clips })
  const withCurrent = reconcileEditConfig(config, storyboards, 'put').config
  const updatedAt = now()
  await db.update(schema.episodes).set({ editConfigJson: withCurrent, updatedAt }).where(eq(schema.episodes.id, ep.id))
  const resolved = await resolveEditProject({ ...ep, editConfigJson: withCurrent, updatedAt }, drama, userId, false)
  return { ...projectResponse(resolved, updatedAt), added_storyboard_ids: resolved.addedStoryboardIds }
}

function projectResponse(resolved: ResolvedEditProject, updatedAt: string) {
  const { config, media, placement, cues } = resolved
  return {
    project: {
      name: config.name, subtitle_enabled: config.subtitle_enabled, dub_enabled: config.dub_enabled,
      subtitle_lang: config.subtitle_lang, dub_lang: config.dub_lang,
    },
    config,
    updated_at: updatedAt,
    storyboards: resolved.storyboards.map(sb => {
      const info = media.get(sb.id)
      return {
        id: sb.id,
        storyboard_number: sb.storyboardNumber,
        title: sb.title,
        description: sb.description,
        video_path: sb.videoUrl || sb.composedVideoUrl,
        duration_ms: info?.durationMs || 0,
        width: info?.width || 0,
        height: info?.height || 0,
        ready: Boolean(info?.ready),
        error: info?.error || null,
      }
    }),
    placement: placement.map(p => ({
      storyboard_id: p.storyboardId,
      order: p.order,
      start_ms: Math.round(p.startUs / 1000),
      end_ms: Math.round(p.endUs / 1000),
      duration_ms: Math.round(p.durationUs / 1000),
      source_in_ms: Math.round(p.sourceInUs / 1000),
      source_out_ms: Math.round(p.sourceOutUs / 1000),
      speed: p.speed,
      transition_to_next: p.transitionToNext,
      transition_ms: Math.round(p.transitionUs / 1000),
    })),
    subtitles: config.subtitle_enabled ? cues.map(c => ({
      id: c.id, storyboard_id: c.storyboardId, text: c.text,
      start_ms: Math.round(c.startUs / 1000), end_ms: Math.round(c.endUs / 1000), truncated: c.truncated,
    })) : [],
    dub_count: config.dub_enabled ? cues.filter(c => c.audioAbs).length : 0,
    total_duration_ms: placement.length ? Math.round(placement[placement.length - 1].endUs / 1000) : 0,
    warnings: resolved.warnings,
    added_storyboard_ids: resolved.addedStoryboardIds,
    removed_storyboard_ids: resolved.removedStoryboardIds,
    skipped_storyboard_ids: resolved.skippedStoryboardIds,
    disabled_storyboard_ids: resolved.disabledStoryboardIds,
  }
}
