/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * 资产图片生成共享逻辑 — 单张/批量路由与生产编排器共用
 * 角色（三视图定妆）/ 场景（固定视角）/ 道具（白底单品）
 */
import { eq, and } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { generateImage } from './generation.js'
import { resolveWorkspaceAttribution } from './workspace-attribution.js'
import { getDramaStylePrompt } from './style-preset.js'
import { ensureCharacterFinalPrompt, ensurePropFinalPrompt, ensureSceneFinalPrompt } from './final-prompt.js'
import { logTaskProgress, logTaskSuccess } from '../utils/task-logger.js'
import { isTurnaroundFrame, turnaroundPrompt, TURNAROUND_FRAMES, type TurnaroundFrame } from '../utils/turnaround-prompts.js'

const CHARACTER_IMAGE_SIZE = '1920x1080'
// 道具图：白底单品静物，方形画布
const PROP_IMAGE_SIZE = '1024x1024'

export interface AssetImageOpts {
  /** 实际操作者；后台巡检等旧调用缺省时回退项目创建者 */
  userId?: number
  workspaceId?: number
  model?: string
  configId?: number
  textModel?: string
  textConfigId?: number
  /** U2：引用主体行作参考图（三表主体行 id，按图像链现状合并进 referenceImages） */
  sourceAssetId?: number
  /** U2：三视图帧型（front|side|back|closeup），命中时走 turnaround 模板不走 finalPrompt */
  frameType?: string
}

export interface BatchImageResult {
  asset_id: number
  task_id: number
}

// 图片任务活跃态：与 asset-watchdog 的去重判定保持一致（排队中也算占着资产）
const ACTIVE_TASK_STATUSES = ['processing', 'pending']

/** 后台巡检/旧调用未传操作者时的兼容回退；请求与生产编排必须显式传 userId。 */
async function dramaOwnerId(dramaId: number | null | undefined): Promise<number | undefined> {
  if (!dramaId) return undefined
  const [d] = await db.select({ userId: schema.dramas.userId }).from(schema.dramas).where(eq(schema.dramas.id, dramaId))
  return d?.userId ?? undefined
}

async function imageWorkspaceId(dramaId: number, userId?: number, workspaceId?: number | null): Promise<number | undefined> {
  const attribution = await resolveWorkspaceAttribution({ dramaId, userId, workspaceId })
  return attribution.workspaceId ?? undefined
}

/**
 * 基于状态的提交去重：同一资产已有进行中的图片任务时，复用其任务 ID 而不新建。
 * 适用所有入口（单个/批量路由、生产编排、看门狗），避免重复点击/多源重提在队列里堆积重复任务。
 */
/** params 快照帧型判定：turnaround 四帧同角色并发提交时去重键按帧隔离 */
function sameFrame(params: string | null, frame: string): boolean {
  try { return (params ? JSON.parse(params).frameType : undefined) === frame } catch { return false }
}

async function findActiveImageTask(kind: 'characterId' | 'sceneId' | 'propId', assetId: number, frameType?: string): Promise<number | null> {
  const rows = await db.select({ id: schema.sysTask.id, status: schema.sysTask.status, params: schema.sysTask.params })
    .from(schema.sysTask)
    .where(and(eq(schema.sysTask.type, 'image'), eq(schema.sysTask[kind], assetId)))
  const active = rows.find(t => ACTIVE_TASK_STATUSES.includes(t.status || '') && (frameType ? sameFrame(t.params, frameType) : true))
  return active?.id ?? null
}

/** U2 引用主体：读主体行主图/参考图合并为生图参考图列表（引用不复制，直接指路径） */
export async function resolveSubjectReferenceImages(sourceAssetId?: number): Promise<string[] | undefined> {
  if (!sourceAssetId) return undefined
  for (const table of [schema.characters, schema.scenes, schema.props]) {
    const [row] = await db.select().from(table).where(eq(table.id, sourceAssetId))
    if (!row) continue
    const refs: string[] = []
    if (row.localPath) refs.push(`/static/${String(row.localPath).replace(/^\/+/, '')}`)
    else if (row.imageUrl) refs.push(String(row.imageUrl))
    try {
      const raw = (row as { referenceImages?: string | null }).referenceImages
      const extra = raw ? JSON.parse(raw) : []
      if (Array.isArray(extra)) refs.push(...extra.filter((r: unknown) => typeof r === 'string' && r))
    } catch { /* 参考图快照损坏时只取主图 */ }
    return refs.length ? [...new Set(refs)].slice(0, 4) : undefined
  }
  return undefined
}

function characterImagePrompt(char: typeof schema.characters.$inferSelect, stylePrompt = '') {
  return [
    stylePrompt || '',
    char.name,
    char.appearance || char.description || '人物立绘',
    char.styling || '',
    '16:9 横版角色定妆照',
    '半身角色海报构图',
    '正面',
    '高质量',
    '白色背景',
  ].filter(Boolean).join(', ')
}

/** 本地兜底提示词：白底单品，不掺杂其他元素 */
function propImagePrompt(prop: typeof schema.props.$inferSelect, stylePrompt = '') {
  return [
    stylePrompt || '',
    `single product photo of ${prop.name}`,
    prop.description || '',
    'isolated on a pure white background',
    'no other objects, no people, no scenery',
    'soft even studio lighting',
    'high detail',
    'no text, no watermark',
  ].filter(Boolean).join(', ')
}

/** 角色图片生成核心逻辑（单个/批量共用）：返回生成任务 ID；episodeId 可空（U2 主体引用三视图无集排队） */
export async function generateCharacterImageFor(id: number, episodeId: number | null, opts: AssetImageOpts = {}): Promise<number> {
  const [char] = await db.select().from(schema.characters).where(eq(schema.characters.id, id))
  if (!char) throw new Error('Character not found')
  if (char.dramaId == null) throw new Error('Character not found') // U2 主体行不走项目生成链
  const dramaId = char.dramaId // 局部捕获，避免 await 后属性窄化失效
  const ep = episodeId ? (await db.select().from(schema.episodes).where(eq(schema.episodes.id, episodeId)))[0] : null
  if (episodeId && !ep) throw new Error('Episode not found')

  // 已有进行中的图片任务：直接复用，不重复提交（幂等）；U2 turnaround 按帧隔离
  const existing = await findActiveImageTask('characterId', id, opts.frameType)
  if (existing) {
    logTaskProgress('CharacterImage', 'duplicate-reuse', { characterId: id, taskId: existing })
    return existing
  }

  const stylePrompt = await getDramaStylePrompt(dramaId)
  const referenceImages = await resolveSubjectReferenceImages(opts.sourceAssetId)
  const userId = opts.userId ?? await dramaOwnerId(dramaId)
  const workspaceId = await imageWorkspaceId(dramaId, userId, opts.workspaceId ?? char.workspaceId)
  // 三视图帧：走 turnaround 模板，跳过 finalPrompt（历史提示词不适用于多帧一致性场景）
  if (isTurnaroundFrame(opts.frameType)) {
    const prompt = turnaroundPrompt(`${char.name}, ${char.appearance || char.description || ''}`, opts.frameType as TurnaroundFrame, stylePrompt)
    return generateImage({ characterId: id, dramaId, prompt, frameType: opts.frameType, referenceImages, model: opts.model, size: CHARACTER_IMAGE_SIZE, configId: opts.configId ?? ep?.imageConfigId ?? undefined, userId, workspaceId })
  }
  if (!ep) throw new Error('Episode not found')
  const finalPrompt = await ensureCharacterFinalPrompt({ ...char, dramaId }, ep.id, false, { model: opts.textModel, configId: opts.textConfigId, userId, workspaceId })
  const prompt = finalPrompt || characterImagePrompt(char, stylePrompt)
  return generateImage({ characterId: id, dramaId, prompt, referenceImages, model: opts.model, size: CHARACTER_IMAGE_SIZE, configId: opts.configId ?? ep.imageConfigId ?? undefined, userId, workspaceId })
}

/** 场景图片生成核心逻辑（单个/批量共用）：返回生成任务 ID */
export async function generateSceneImageFor(id: number, episodeId: number, opts: AssetImageOpts = {}): Promise<number> {
  const [scene] = await db.select().from(schema.scenes).where(eq(schema.scenes.id, id))
  if (!scene) throw new Error('Scene not found')
  if (scene.dramaId == null) throw new Error('Scene not found') // U2 主体行不走项目生成链
  const dramaId = scene.dramaId // 局部捕获，避免 await 后属性窄化失效
  const [ep] = await db.select().from(schema.episodes).where(eq(schema.episodes.id, episodeId))
  if (!ep) throw new Error('Episode not found')

  // 已有进行中的图片任务：直接复用，不重复提交（幂等）
  const existing = await findActiveImageTask('sceneId', id, opts.frameType)
  if (existing) {
    logTaskProgress('SceneImage', 'duplicate-reuse', { sceneId: id, taskId: existing })
    return existing
  }

  const stylePrompt = await getDramaStylePrompt(dramaId)
  const referenceImages = await resolveSubjectReferenceImages(opts.sourceAssetId)
  const userId = opts.userId ?? await dramaOwnerId(dramaId)
  const workspaceId = await imageWorkspaceId(dramaId, userId, opts.workspaceId ?? scene.workspaceId)
  const finalPrompt = await ensureSceneFinalPrompt({ ...scene, dramaId }, ep.id, false, { model: opts.textModel, configId: opts.textConfigId, userId, workspaceId })
  const prompt = finalPrompt || [
    stylePrompt || '',
    scene.location,
    scene.time || '',
    scene.prompt || '高质量场景',
    scene.lighting || '电影感光影',
  ].filter(Boolean).join(', ')

  await db.update(schema.scenes).set({ status: 'processing', updatedAt: now() }).where(eq(schema.scenes.id, id))
  return generateImage({ sceneId: id, dramaId, prompt, referenceImages, model: opts.model, configId: opts.configId ?? ep.imageConfigId ?? undefined, userId, workspaceId })
}

/** 道具图片生成核心逻辑（单个/批量共用）：返回生成任务 ID */
export async function generatePropImageFor(id: number, episodeId: number, opts: AssetImageOpts = {}): Promise<number> {
  const [prop] = await db.select().from(schema.props).where(eq(schema.props.id, id))
  if (!prop) throw new Error('Prop not found')
  if (prop.dramaId == null) throw new Error('Prop not found') // U2 主体行不走项目生成链
  const dramaId = prop.dramaId // 局部捕获，避免 await 后属性窄化失效
  const [ep] = await db.select().from(schema.episodes).where(eq(schema.episodes.id, episodeId))
  if (!ep) throw new Error('Episode not found')

  // 已有进行中的图片任务：直接复用，不重复提交（幂等）
  const existing = await findActiveImageTask('propId', id, opts.frameType)
  if (existing) {
    logTaskProgress('PropImage', 'duplicate-reuse', { propId: id, taskId: existing })
    return existing
  }

  const stylePrompt = await getDramaStylePrompt(dramaId)
  const referenceImages = await resolveSubjectReferenceImages(opts.sourceAssetId)
  const userId = opts.userId ?? await dramaOwnerId(dramaId)
  const workspaceId = await imageWorkspaceId(dramaId, userId, opts.workspaceId ?? prop.workspaceId)
  const finalPrompt = await ensurePropFinalPrompt({ ...prop, dramaId }, ep.id, false, { model: opts.textModel, configId: opts.textConfigId, userId, workspaceId })
  const prompt = finalPrompt || propImagePrompt(prop, stylePrompt)
  return generateImage({ propId: id, dramaId, prompt, referenceImages, model: opts.model, size: PROP_IMAGE_SIZE, configId: opts.configId ?? ep.imageConfigId ?? undefined, userId, workspaceId })
}

type AssetKind = 'character' | 'scene' | 'prop'
const KIND_LABEL: Record<AssetKind, string> = { character: 'CharacterImage', scene: 'SceneImage', prop: 'PropImage' }

/** U2：角色三视图四帧排队（front/side/back/closeup 各一条 sys_task；复用既有去重守卫，按帧隔离） */
export async function queueCharacterTurnaround(characterId: number, episodeId: number | null, opts: AssetImageOpts = {}): Promise<number[]> {
  const taskIds: number[] = []
  for (const frame of TURNAROUND_FRAMES) {
    try {
      taskIds.push(await generateCharacterImageFor(characterId, episodeId, { ...opts, frameType: frame }))
    } catch (e) {
      logTaskProgress('CharacterImage', 'turnaround-frame-skipped', { characterId, frame, error: (e as Error).message })
    }
  }
  return taskIds
}

async function batchGenerate(
  kind: AssetKind,
  episodeId: number,
  ids: number[],
  genFor: (id: number, episodeId: number, opts: AssetImageOpts) => Promise<number>,
  opts: AssetImageOpts,
): Promise<BatchImageResult[]> {
  const results: BatchImageResult[] = []
  for (const id of ids) {
    try {
      results.push({ asset_id: id, task_id: await genFor(id, episodeId, opts) })
    } catch { /* 单个资产失败不阻塞批量，编排器按终态校验兜底 */ }
  }
  logTaskSuccess(KIND_LABEL[kind], 'batch-generate', { episodeId, requested: ids.length, started: results.length })
  return results
}

export function batchGenerateCharacterImages(episodeId: number, ids: number[], opts: AssetImageOpts = {}) {
  return batchGenerate('character', episodeId, ids, generateCharacterImageFor, opts)
}

export function batchGenerateSceneImages(episodeId: number, ids: number[], opts: AssetImageOpts = {}) {
  return batchGenerate('scene', episodeId, ids, generateSceneImageFor, opts)
}

export function batchGeneratePropImages(episodeId: number, ids: number[], opts: AssetImageOpts = {}) {
  return batchGenerate('prop', episodeId, ids, generatePropImageFor, opts)
}
