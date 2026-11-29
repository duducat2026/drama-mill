/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 重制协议纯函数：配置形状、提示词约束与费用快照比较。 */
import { OverseasError } from './overseas-errors.js'
import { parseLanguageCode, type LanguageCode } from './translate-types.js'
import { normalizeFramePercent } from '../utils/frame-time.js'

export const REMAKE_MODES = ['same_culture', 'cross_culture'] as const
export type RemakeMode = typeof REMAKE_MODES[number]
export const REMAKE_REFERENCE_MODES = ['none', 'current', 'previous'] as const
export type RemakeReferenceMode = typeof REMAKE_REFERENCE_MODES[number]
export const LOCALIZATION_KEYS = ['wardrobe', 'hair', 'props'] as const
export type LocalizationKey = typeof LOCALIZATION_KEYS[number]
export type RemakeLocalization = Record<LocalizationKey, boolean>

export interface RemakeShotConfig {
  storyboard_id: number
  reference_mode: RemakeReferenceMode
  frame_source_storyboard_id: number | null
  frame_path: string | null
  frame_percent: number
}

export interface RemakeConfig {
  version: 1
  target_lang: LanguageCode
  style_value: string
  remake_mode: RemakeMode
  localization: RemakeLocalization
  shots: RemakeShotConfig[]
}

export interface RemakeReference {
  name: string
  path: string
}

export interface RemakePromptInput {
  basePrompt: string
  dialogue: string
  targetLang: LanguageCode
  stylePrompt: string
  remakeMode: RemakeMode
  localization: RemakeLocalization
  references: RemakeReference[]
}

export interface RemakeCostSnapshot {
  provider: string | null
  model: string
  count: number
  seconds: number
  user_price: number | null
  list_price: number | null
  missing: boolean
  billing_type: string | null
  threshold?: number
  over_threshold?: boolean
}

export interface RemakeGenerationOptions {
  configId: number | null
  model: string
  duration: number
  aspectRatio: string
  resolution: string
}

export interface RemakeTaskFailure {
  storyboard_id: number
  task_id: number | null
  error: string
}

export interface RemakeTaskParams {
  version: 1
  config: RemakeConfig
  stylePrompt: string
  shotIds: number[]
  childTaskIds: number[]
  nextIndex: number
  failures: RemakeTaskFailure[]
  generation: RemakeGenerationOptions
  costSnapshot: RemakeCostSnapshot
  summary?: { total: number; completed: number; failed: number }
}

function objectValue(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '重制配置必须是 JSON 对象', 400)
  }
  return value as Record<string, unknown>
}

function positiveId(value: unknown): number {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) throw new OverseasError('INVALID_REMAKE_CONFIG', '分镜 ID 无效', 400)
  return id
}

function safeFramePath(value: unknown): string | null {
  if (value == null || value === '') return null
  if (typeof value !== 'string' || value.length > 512) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '参考帧路径无效', 400)
  }
  const framePath = value.trim()
  if (!framePath.startsWith('static/images/') || framePath.includes('\\') || /[\0\r\n]/.test(framePath)
    || framePath.split('/').some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '参考帧路径格式不安全', 400)
  }
  return framePath
}

/** 完整配置解析；同文化版拒绝任何本地化开关，重复分镜与非法引用模式直接拒绝。 */
export function parseRemakeConfig(raw: unknown): RemakeConfig {
  const value = objectValue(raw)
  if (value.version != null && value.version !== 1) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '不支持的重制配置版本', 400)
  }
  const targetLang = parseLanguageCode(value.target_lang)
  if (!targetLang) throw new OverseasError('INVALID_LANGUAGE', '目标语言无效', 400)
  const styleValue = typeof value.style_value === 'string' ? value.style_value.trim() : ''
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(styleValue)) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '出海风格 key 无效', 400)
  }
  const remakeMode = value.remake_mode ?? value.mode ?? 'same_culture'
  if (!(REMAKE_MODES as readonly string[]).includes(String(remakeMode))) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '重制幅度无效', 400)
  }
  const mode = remakeMode as RemakeMode
  const localizationRaw = objectValue(value.localization ?? {})
  const localization = Object.fromEntries(LOCALIZATION_KEYS.map((key) => [key, localizationRaw[key] === true])) as RemakeLocalization
  if (mode === 'same_culture' && LOCALIZATION_KEYS.some((key) => localization[key])) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '同文化版不能开启本地化替换', 400)
  }
  if (value.shots != null && !Array.isArray(value.shots)) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '分镜配置必须是数组', 400)
  }
  const seen = new Set<number>()
  const shots = ((value.shots || []) as unknown[]).map((item) => {
    const shot = objectValue(item)
    const storyboardId = positiveId(shot.storyboard_id)
    if (seen.has(storyboardId)) throw new OverseasError('INVALID_REMAKE_CONFIG', '分镜配置重复', 400)
    seen.add(storyboardId)
    const frameSourceId = shot.frame_source_storyboard_id == null ? null : positiveId(shot.frame_source_storyboard_id)
    const framePath = safeFramePath(shot.frame_path)
    let referenceMode = shot.reference_mode ?? shot.mode
    if (referenceMode == null) {
      referenceMode = shot.use_previous_frame === true ? 'previous'
        : frameSourceId && frameSourceId !== storyboardId ? 'previous'
          : framePath ? 'current' : 'none'
    }
    if (!(REMAKE_REFERENCE_MODES as readonly string[]).includes(String(referenceMode))) {
      throw new OverseasError('INVALID_REMAKE_CONFIG', '分镜参考模式无效', 400)
    }
    const normalizedMode = referenceMode as RemakeReferenceMode
    if (normalizedMode === 'previous' && (!frameSourceId || frameSourceId === storyboardId)) {
      throw new OverseasError('INVALID_REMAKE_CONFIG', '上一镜参考缺少有效源分镜', 400)
    }
    if (normalizedMode === 'current' && frameSourceId && frameSourceId !== storyboardId) {
      throw new OverseasError('INVALID_REMAKE_CONFIG', '当前镜参考的源分镜不匹配', 400)
    }
    return {
      storyboard_id: storyboardId,
      reference_mode: normalizedMode,
      frame_source_storyboard_id: normalizedMode === 'none' ? null : frameSourceId ?? storyboardId,
      frame_path: normalizedMode === 'none' ? null : framePath,
      frame_percent: normalizeFramePercent(shot.frame_percent),
    }
  })
  return { version: 1, target_lang: targetLang, style_value: styleValue, remake_mode: mode, localization, shots }
}

/** 两种幅度都锁定身份与剧情，只允许调整视觉语境；参考图顺序与 generation 参数一致。 */
export function buildRemakePrompt(input: RemakePromptInput): string {
  const modeConstraint = input.remakeMode === 'same_culture'
    ? '同文化版：保留原文化语境、时代、地域、服饰、发型、建筑与道具，只调整质感、摄影、光影、节奏和目标语对白。'
    : '跨文化版：按目标地区适配文化语境，只允许本地化已开启的服饰、发型或场景道具；保留时代背景与剧情因果。'
  const localization = LOCALIZATION_KEYS.map((key) => `${key}=${input.localization[key] ? 'localize' : 'preserve'}`).join(', ')
  const references = input.references.map((ref, index) => `@图片${index + 1} ${ref.name}: ${ref.path}`).join('\n')
  return [
    input.basePrompt.trim(),
    input.dialogue.trim() ? `目标语言对白（${input.targetLang}）：\n${input.dialogue.trim()}` : '',
    input.stylePrompt.trim(),
    modeConstraint,
    `本地化开关：${localization}`,
    '保持角色身份、面部特征、人物关系与剧情因果；禁止换脸、换人种、身份替换或改变人物种族。',
    references ? `图片参考（按顺序对应）：\n${references}` : '',
  ].filter(Boolean).join('\n\n')
}

function moneyEqual(left: unknown, right: unknown): boolean {
  if (left == null || right == null) return left == null && right == null
  return Math.abs(Number(left) - Number(right)) < 0.005
}

/** 服务端重估后与客户端快照比较；模型、镜数、时长、缺失价状态和金额都必须一致。 */
export function estimateSnapshotMatches(expected: unknown, actual: RemakeCostSnapshot): boolean {
  const value = objectValue(expected)
  return value.provider === actual.provider
    && value.model === actual.model
    && Number(value.count) === actual.count
    && Math.abs(Number(value.seconds) - actual.seconds) < 0.001
    && value.missing === actual.missing
    && value.billing_type === actual.billing_type
    && moneyEqual(value.user_price, actual.user_price)
    && moneyEqual(value.list_price, actual.list_price)
}

function idList(value: unknown): number[] {
  if (!Array.isArray(value)) throw new OverseasError('INVALID_REMAKE_CONFIG', '重制任务分镜清单无效', 409)
  const ids = value.map(positiveId)
  if (new Set(ids).size !== ids.length) throw new OverseasError('INVALID_REMAKE_CONFIG', '重制任务分镜清单重复', 409)
  return ids
}

function nullableId(value: unknown): number | null {
  return value == null || value === '' ? null : positiveId(value)
}

function shortText(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.slice(0, 2000) : fallback
}

/** 父任务只保存配置、风格、ID 与费用快照，不保存台词或译文正文。 */
export function parseRemakeTaskParams(raw: unknown): RemakeTaskParams {
  let parsed: unknown = raw
  if (typeof raw === 'string') {
    try { parsed = JSON.parse(raw) } catch { throw new OverseasError('INVALID_REMAKE_CONFIG', '重制任务参数损坏', 409) }
  }
  const value = objectValue(parsed)
  if (value.version !== 1) throw new OverseasError('INVALID_REMAKE_CONFIG', '重制任务版本无效', 409)
  const config = parseRemakeConfig(value.config)
  const shotIds = idList(value.shotIds)
  if (!shotIds.length) throw new OverseasError('INVALID_REMAKE_CONFIG', '重制任务没有分镜', 409)
  const childTaskIds = idList(value.childTaskIds || [])
  const nextIndex = Number(value.nextIndex)
  if (!Number.isInteger(nextIndex) || nextIndex < 0 || nextIndex > shotIds.length) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '重制任务进度无效', 409)
  }
  const generationValue = objectValue(value.generation)
  const duration = Number(generationValue.duration)
  if (!Number.isFinite(duration) || duration <= 0 || duration > 600) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '重制任务时长无效', 409)
  }
  const model = shortText(generationValue.model).trim()
  if (!model) throw new OverseasError('INVALID_REMAKE_CONFIG', '重制任务模型无效', 409)
  const failuresValue = Array.isArray(value.failures) ? value.failures : []
  const failures = failuresValue.map((item) => {
    const failure = objectValue(item)
    return {
      storyboard_id: positiveId(failure.storyboard_id),
      task_id: nullableId(failure.task_id),
      error: shortText(failure.error, '重制失败').slice(0, 500),
    }
  })
  const costValue = objectValue(value.costSnapshot)
  const costSnapshot: RemakeCostSnapshot = {
    provider: typeof costValue.provider === 'string' ? costValue.provider : null,
    model: shortText(costValue.model).trim(),
    count: Number(costValue.count),
    seconds: Number(costValue.seconds),
    user_price: costValue.user_price == null ? null : Number(costValue.user_price),
    list_price: costValue.list_price == null ? null : Number(costValue.list_price),
    missing: costValue.missing === true,
    billing_type: typeof costValue.billing_type === 'string' ? costValue.billing_type : null,
    threshold: costValue.threshold == null ? undefined : Number(costValue.threshold),
    over_threshold: costValue.over_threshold === true,
  }
  const summaryValue = value.summary && typeof value.summary === 'object' ? objectValue(value.summary) : null
  return {
    version: 1, config, stylePrompt: typeof value.stylePrompt === 'string' ? value.stylePrompt : '', shotIds, childTaskIds,
    nextIndex, failures, costSnapshot,
    generation: {
      configId: nullableId(generationValue.configId), model, duration,
      aspectRatio: shortText(generationValue.aspectRatio, '16:9'),
      resolution: shortText(generationValue.resolution, '720p'),
    },
    summary: summaryValue ? {
      total: Number(summaryValue.total), completed: Number(summaryValue.completed), failed: Number(summaryValue.failed),
    } : undefined,
  }
}

export function isTerminalRemakeTaskStatus(status: unknown): boolean {
  return status === 'completed' || status === 'failed'
}
