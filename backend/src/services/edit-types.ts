/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U4 工程单、placement 与媒体输入的共享类型；时间字段内部统一微秒。 */
import { z } from 'zod'
import { LANGUAGE_CODES } from './translate-types.js'

export class EditError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const EDIT_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const
export const EDIT_TRANSITIONS = ['none', 'dissolve', 'fade_black', 'fade_white', 'wipe_left', 'wipe_right'] as const

export const editClipSchema = z.object({
  storyboard_id: z.number().int().positive(),
  enabled: z.boolean().default(true),
  trim_in_ms: z.number().int().min(0).default(0),
  trim_out_ms: z.number().int().positive().nullable().default(null),
  speed: z.union(EDIT_SPEEDS.map(v => z.literal(v))).default(1),
  volume: z.number().min(0).max(2).default(1),
  volume_end: z.number().min(0).max(2).default(1),
  fade_in_ms: z.number().int().min(0).max(5000).default(0),
  fade_out_ms: z.number().int().min(0).max(5000).default(0),
  transition_to_next: z.enum(EDIT_TRANSITIONS).default('none'),
  transition_ms: z.number().int().min(0).max(3000).default(0),
}).superRefine((clip, ctx) => {
  if (clip.trim_out_ms != null && clip.trim_out_ms <= clip.trim_in_ms) {
    ctx.addIssue({ code: 'custom', path: ['trim_out_ms'], message: '出点必须大于入点' })
  }
  if (clip.transition_to_next !== 'none' && clip.transition_ms < 100) {
    ctx.addIssue({ code: 'custom', path: ['transition_ms'], message: '启用转场时时长为 100–3000ms' })
  }
  if (clip.transition_to_next === 'none' && clip.transition_ms !== 0) {
    ctx.addIssue({ code: 'custom', path: ['transition_ms'], message: '未启用转场时时长必须为 0' })
  }
})

const editLanguageSchema = z.preprocess(
  value => value == null || value === '' ? 'source' : (typeof value === 'string' ? value.trim().toLowerCase() : value),
  z.union([z.literal('source'), z.enum(LANGUAGE_CODES)]),
)

export const editConfigSchema = z.object({
  schema: z.literal(1).default(1),
  name: z.string().trim().min(1).max(120).default('剪辑工程'),
  subtitle_enabled: z.boolean().default(false),
  dub_enabled: z.boolean().default(false),
  subtitle_lang: editLanguageSchema.default('source'),
  dub_lang: editLanguageSchema.default('source'),
  clips: z.array(editClipSchema).default([]),
}).superRefine((config, ctx) => {
  const ids = config.clips.map(c => c.storyboard_id)
  if (new Set(ids).size !== ids.length) {
    ctx.addIssue({ code: 'custom', path: ['clips'], message: '同一分镜只能出现一次' })
  }
})

export type EditClipConfig = z.infer<typeof editClipSchema>
export type EditConfig = z.infer<typeof editConfigSchema>

export interface EditMedia {
  abs: string
  relativePath: string
  durationMs: number
  width: number
  height: number
  fps: number
  hasAudio: boolean
  ready: boolean
  error?: string
}

export interface EditPlacementClip {
  storyboardId: number
  order: number
  startUs: number
  endUs: number
  durationUs: number
  sourceInUs: number
  sourceOutUs: number
  speed: number
  volume: number
  volumeEnd: number
  fadeInUs: number
  fadeOutUs: number
  transitionToNext: EditClipConfig['transition_to_next']
  transitionUs: number
}

export interface EditCue {
  id: number
  sourceSubtitleId?: number
  storyboardId: number
  seq: number
  text: string
  startUs: number
  endUs: number
  sourceStartUs: number
  sourceEndUs: number
  audioPath: string | null
  audioAbs: string | null
  audioDurationUs: number
  audioSourceOffsetUs: number
  speed: number
  truncated: boolean
}

export interface EditStoryboardView {
  id: number
  storyboard_number: number
  title: string | null
  description: string | null
  video_path: string | null
  duration_ms: number
  width: number
  height: number
  ready: boolean
  error: string | null
}

export function defaultEditClip(storyboardId: number): EditClipConfig {
  return editClipSchema.parse({ storyboard_id: storyboardId })
}

export function defaultEditConfig(name: string, storyboards: { id: number }[]): EditConfig {
  return editConfigSchema.parse({
    name: name.trim() || '剪辑工程',
    clips: storyboards.map(sb => defaultEditClip(sb.id)),
  })
}

export function parseEditConfig(input: unknown): EditConfig {
  const result = editConfigSchema.safeParse(input)
  if (!result.success) {
    throw new EditError(400, result.error.issues[0]?.message || '工程配置格式错误')
  }
  return result.data
}

export function parseStoredEditConfig(value: unknown): EditConfig {
  let raw = value
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw) } catch { throw new EditError(409, '剪辑工程 JSON 已损坏，请重置工程') }
  }
  if (raw == null) throw new EditError(409, '剪辑工程不存在')
  try {
    return parseEditConfig(raw)
  } catch (err) {
    if (err instanceof EditError && err.status === 409) throw err
    throw new EditError(409, `剪辑工程配置无法读取：${(err as Error).message}`)
  }
}

export function reconcileEditConfig(
  config: EditConfig,
  storyboards: { id: number }[],
  mode: 'get' | 'put',
): { config: EditConfig; addedStoryboardIds: number[]; removedStoryboardIds: number[] } {
  const currentIds = new Set(storyboards.map(sb => sb.id))
  const configuredIds = new Set(config.clips.map(c => c.storyboard_id))
  const removedStoryboardIds = config.clips.filter(c => !currentIds.has(c.storyboard_id)).map(c => c.storyboard_id)
  if (mode === 'put' && removedStoryboardIds.length) {
    throw new EditError(400, `工程包含已删除或未知分镜：${removedStoryboardIds.join('、')}`)
  }
  const addedStoryboardIds = storyboards.filter(sb => !configuredIds.has(sb.id)).map(sb => sb.id)
  const clips = mode === 'get' ? config.clips.filter(c => currentIds.has(c.storyboard_id)) : [...config.clips]
  clips.push(...addedStoryboardIds.map(defaultEditClip))
  return {
    config: parseEditConfig({ ...config, clips }),
    addedStoryboardIds,
    removedStoryboardIds,
  }
}

export function assertLocalDraftRoot(value: string): string {
  const root = String(value || '').trim()
  const unixAbsolute = root.startsWith('/') && !root.startsWith('//')
  const windowsAbsolute = /^[A-Za-z]:[\\/]/.test(root)
  if (!root || (!unixAbsolute && !windowsAbsolute) || /[\0\r\n]/.test(root) || /^https?:/i.test(root) || /[<>|]/.test(root)) {
    throw new EditError(400, '请填写本机剪映草稿目录的绝对路径')
  }
  return root.replace(/[\\/]+$/, '')
}

function cleanDraftName(value: unknown): string {
  return String(value || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '')
}

export function safeDraftName(value: string, fallback = '剪辑工程'): string {
  return (cleanDraftName(value) || cleanDraftName(fallback) || '剪辑工程').slice(0, 80).replace(/[. ]+$/, '')
}
