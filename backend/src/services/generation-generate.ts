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
 * 图片/视频生成任务提交入口（拆分自 generation.ts）：解析配置 → 创建 sys_task → 入队执行。
 * 「设置页单次生成测试」标记 configTest + noBalance：全链路禁止任何自动再来一次。
 */
import { getActiveConfig, getConfigById, getResumeConfigById } from './ai.js'
import { assertAiCallEnabled } from './ai-switch.js'
import { composeShotPrompt } from './shot-prompt.js'
import { estimateVideoBatch } from './cost-estimate.js'
import { db, schema } from '../db/index.js'
import { eq } from 'drizzle-orm'
import { logTaskPayload, logTaskStart } from '../utils/task-logger.js'
import { createTask } from './generation-queue.js'
import { taskLabel } from './generation-shared.js'
import type { TaskType } from './generation-shared.js'
import type { AIConfig } from './adapters/types'
import { pricingUserId, resolveWorkspaceAttribution } from './workspace-attribution.js'
import { workspacesEnabled } from '../utils/workspace-scope.js'

interface GenerateImageParams {
  storyboardId?: number
  dramaId?: number
  sceneId?: number
  characterId?: number
  propId?: number
  prompt: string
  model?: string
  size?: string
  referenceImages?: string[]
  frameType?: string
  configId?: number
  userId?: number
  workspaceId?: number
  source?: 'open' | 'playground'
  openJobId?: number
  resume?: boolean
}

interface GenerateVideoParams {
  storyboardId?: number
  dramaId?: number
  episodeId?: number
  prompt: string
  model?: string
  referenceMode?: string
  imageUrl?: string
  firstFrameUrl?: string
  lastFrameUrl?: string
  referenceImageUrls?: string[]
  referenceVideoUrls?: string[]
  referenceAudioUrls?: string[]
  generateAudio?: boolean
  duration?: number
  aspectRatio?: string
  resolution?: string
  configId?: number
  userId?: number
  workspaceId?: number
  source?: 'open' | 'playground'
  openJobId?: number
  resume?: boolean
  noBalance?: boolean
  /** U6：反向提示词（原生 provider 独立参数；非原生已拼后缀，此字段留空） */
  negativePrompt?: string
  /** U6：提交时成本预估快照（元，折后），供预估 vs 实际对账 */
  estimateUserPrice?: number
  /** U6：关闭镜头参数注入（平台直生成等无分镜语义场景显式跳过） */
  applyShotTags?: boolean
  /** U5：重制子任务默认只落任务历史，应用分镜由显式 apply 路由负责 */
  applyToStoryboard?: boolean
  u5Remake?: Record<string, unknown>
}

async function lockedTaskConfig(
  configId: number,
  userId: number | undefined,
  workspaceId: number | null,
  workspaceType: 'personal' | 'team' | null,
  resume = false,
) {
  const config = resume
    ? await getResumeConfigById(configId)
    : await getConfigById(configId, userId, workspaceId)
  if (!config || !resume || !workspacesEnabled()) return config
  if (workspaceType === 'team') return config.workspaceId === workspaceId ? config : null
  return config.workspaceId == null || config.workspaceId === workspaceId ? config : null
}

export async function generateImage(params: GenerateImageParams): Promise<number> {
  // 先按项目解析工作室，再在同一作用域内解析锁定/活跃配置，禁止团队项目回退个人配置。
  const attribution = await resolveWorkspaceAttribution(params)
  const workspaceId = attribution.workspaceId
  const config = params.configId
    ? (await lockedTaskConfig(params.configId, params.userId, workspaceId, attribution.workspaceType, params.resume))
      ?? (params.resume ? null : await getActiveConfig('image', params.userId, workspaceId))
    : await getActiveConfig('image', params.userId, workspaceId)
  if (!config) throw new Error('未配置图片模型，请先到「设置」页添加并启用 AI 服务')

  const id = await createTask('image', config, {
    storyboardId: params.storyboardId,
    dramaId: params.dramaId,
    sceneId: params.sceneId,
    characterId: params.characterId,
    propId: params.propId,
    prompt: params.prompt,
    model: params.model || config.model,
    userId: params.userId,
    workspaceId: attribution.workspaceId ?? undefined,
    source: params.source,
    openJobId: params.openJobId,
  }, {
    size: params.size || '1920x1080',
    frameType: params.frameType,
    referenceImages: params.referenceImages,
  })

  logTaskStart('ImageTask', 'enqueue', {
    id,
    provider: config.provider,
    storyboardId: params.storyboardId,
    sceneId: params.sceneId,
    characterId: params.characterId,
    frameType: params.frameType,
    model: params.model || config.model,
  })
  logTaskPayload('ImageTask', 'enqueue params', {
    id,
    config: { provider: config.provider, model: config.model, baseUrl: config.baseUrl },
    params,
  })
  return id
}

export async function generateVideo(params: GenerateVideoParams): Promise<number> {
  // 先按项目解析工作室；U5 费用快照绑定真实配置与模型，禁止静默跨工作室回退。
  const attribution = await resolveWorkspaceAttribution(params)
  const workspaceId = attribution.workspaceId
  const lockedConfig = params.configId
    ? await lockedTaskConfig(params.configId, params.userId, workspaceId, attribution.workspaceType, params.resume)
    : null
  const config = params.configId
    ? (params.u5Remake || params.resume ? lockedConfig : lockedConfig ?? await getActiveConfig('video', params.userId, workspaceId))
    : await getActiveConfig('video', params.userId, workspaceId)
  if (!config) throw new Error('未配置视频模型，请先到「设置」页添加并启用 AI 服务')
  if (params.u5Remake) {
    const model = params.model || config.model
    if (typeof params.u5Remake.costProvider === 'string' && params.u5Remake.costProvider !== config.provider) {
      throw new Error('重制费用对应的视频厂商已变化，请重新确认')
    }
    if (config.models?.length && !config.models.includes(model)) throw new Error('重制模型不属于所选视频配置')
    params.noBalance = true
  }

  // U6 镜头参数注入：带分镜语义的任务在入队前统一预处理（扩写/标签/反向提示词分流），
  // 成品 prompt 随 sys_task 落库 → 重试/恢复链天然幂等；旧分镜新列全空时短路透传行为不变
  if (params.storyboardId && params.applyShotTags !== false) {
    const [sbRow] = await db.select().from(schema.storyboards).where(eq(schema.storyboards.id, params.storyboardId))
    if (sbRow) {
      const composed = await composeShotPrompt(sbRow, config.provider, { storyboardId: sbRow.id, userId: params.userId, workspaceId }, params.prompt || '')
      if (composed) {
        params.prompt = composed.prompt
        if (composed.negativePrompt) params.negativePrompt = composed.negativePrompt
      }
    }
  }

  // U6 预估快照（对账口径）：调用方未指定时按实际计费模型自动预估一次（查价链 60s 缓存，失败不阻断入队）
  if (params.estimateUserPrice === undefined) {
    try {
      const est = await estimateVideoBatch({
        provider: config.provider, model: params.model || config.model,
        count: 1, seconds: params.duration || 5, userId: pricingUserId(attribution, params.userId),
      })
      if (!est.missing) params.estimateUserPrice = est.userPrice ?? est.listPrice ?? undefined
    } catch { /* 预估失败随账无对照，不阻断 */ }
  }

  const id = await createTask('video', config, {
    storyboardId: params.storyboardId,
    dramaId: params.dramaId,
    episodeId: params.episodeId,
    prompt: params.prompt,
    model: params.model || config.model,
    userId: params.userId,
    workspaceId: attribution.workspaceId ?? undefined,
    source: params.source,
    openJobId: params.openJobId,
  }, {
    episodeId: params.episodeId,
    applyToStoryboard: params.applyToStoryboard,
    u5Remake: params.u5Remake,
    referenceMode: params.referenceMode || 'reference',
    imageUrl: params.imageUrl,
    firstFrameUrl: params.firstFrameUrl,
    lastFrameUrl: params.lastFrameUrl,
    referenceImageUrls: params.referenceImageUrls,
    referenceVideoUrls: params.referenceVideoUrls,
    referenceAudioUrls: params.referenceAudioUrls,
    generateAudio: params.generateAudio === false ? 0 : 1,
    duration: params.duration || 5,
    aspectRatio: params.aspectRatio || '16:9',
    // 保留高分辨率档位透传（MiniMax 768P/2K），火山等适配器内部自行归并
    resolution: ['480p', '720p', '1080p', '2K'].includes(params.resolution || '') ? params.resolution : '720p',
    // 锁定模型（用户显式指定）：提交时跳过多模型分流，按任务落库模型直发（含自动重试链路）
    noBalance: params.noBalance ? true : undefined,
    // U6：反向提示词（仅原生 provider 会赋值）与预估快照（对账用，不参与提交体）
    negativePrompt: params.negativePrompt || undefined,
    estimateUserPrice: params.estimateUserPrice ?? undefined,
  })

  logTaskStart('VideoTask', 'enqueue', {
    id,
    provider: config.provider,
    storyboardId: params.storyboardId,
    dramaId: params.dramaId,
    episodeId: params.episodeId,
    referenceMode: params.referenceMode || 'reference',
    duration: params.duration || 5,
  })
  logTaskPayload('VideoTask', 'enqueue params', {
    id,
    config: { provider: config.provider, model: config.model, baseUrl: config.baseUrl },
    params,
  })
  return id
}

/** 设置页单次生成测试：复用队列、落盘和计价，不关联项目、不分流模型。
 *  任务标记 configTest，全链路禁止任何「自动再来一次」：限流退避、配置故障回退、
 *  素材失效重排、绿网提示词自动修正重提、看门狗自动重提、人工重试全部不适用。 */
export async function generateConfigTest(type: TaskType, config: AIConfig, prompt: string, userId: number, workspaceId?: number | null, referenceImageUrl?: string): Promise<number> {
  await assertAiCallEnabled(userId)
  return createTask(type, config, { prompt, model: config.model, userId, workspaceId: workspaceId ?? undefined }, {
    configTest: true,
    noBalance: true,
    size: '1024x1024',
    duration: 5,
    resolution: '720p',
    aspectRatio: '16:9',
    generateAudio: 0,
    referenceMode: 'reference',
    ...(/r2v/i.test(config.model)
      ? { referenceImageUrls: referenceImageUrl ? [referenceImageUrl] : [] }
      : { firstFrameUrl: referenceImageUrl }),
  })
}
