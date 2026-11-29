/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 重制发起：配置/源视频/对白预检、服务端费用确认、父任务与逐镜 runner。 */
import { and, eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { logTaskError } from '../utils/task-logger.js'
import { getActiveConfig, getConfigById } from './ai.js'
import { confirmRemakeCost, estimateRemakeCost } from './remake-cost.js'
import { getRemakeConfig, validateRemakeConfig } from './remake-config.js'
import { resolveRemakeVideo } from './remake-paths.js'
import { buildShotRemakePrompt } from './remake-prompt.js'
import { parseRemakeConfig, type RemakeConfig, type RemakeShotConfig } from './remake-protocol.js'
import { runRemakeTask } from './remake-runner.js'
import { OverseasError } from './overseas-errors.js'
import { createNonMediaTask, finishNonMediaTask, withNonMediaTaskLock } from './nonmedia-task.js'
import type { TranslationScope } from './translate-crud.js'
import { pricingUserId, resolveWorkspaceAttribution } from './workspace-attribution.js'

const MAX_REMAKE_SHOTS = 200
const RESOLUTIONS = new Set(['480p', '720p', '1080p', '2K'])
const ASPECT_RATIOS = new Set(['16:9', '9:16', '1:1', '4:3', '3:4'])

export interface StartRemakeInput {
  storyboard_ids?: unknown
  storyboard_id?: unknown
  config_id?: unknown
  model?: unknown
  duration?: unknown
  aspect_ratio?: unknown
  resolution?: unknown
  confirmed?: unknown
  estimate?: unknown
  estimate_snapshot?: unknown
}

function positiveId(value: unknown): number {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) throw new OverseasError('INVALID_REMAKE_CONFIG', '分镜 ID 无效', 400)
  return id
}

function requestedIds(input: StartRemakeInput): number[] | null {
  const raw = input.storyboard_ids ?? input.storyboard_id
  if (raw == null) return null
  const values = Array.isArray(raw) ? raw : [raw]
  const ids = values.map(positiveId)
  if (!ids.length || new Set(ids).size !== ids.length || ids.length > MAX_REMAKE_SHOTS) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '重制分镜清单无效或数量超限', 400)
  }
  return ids
}

function defaultShot(storyboardId: number): RemakeShotConfig {
  return {
    storyboard_id: storyboardId, reference_mode: 'none', frame_source_storyboard_id: null,
    frame_path: null, frame_percent: 50,
  }
}

function selectedShotIds(input: StartRemakeInput, config: RemakeConfig, storyboards: Awaited<ReturnType<typeof validateRemakeConfig>>['storyboards']) {
  const requested = requestedIds(input)
  const ids = requested ?? (config.shots.length ? config.shots.map((shot) => shot.storyboard_id) : storyboards.filter((row) => row.videoUrl).map((row) => row.id))
  if (!ids.length || ids.length > MAX_REMAKE_SHOTS) throw new OverseasError('INVALID_REMAKE_CONFIG', '没有可重制的分镜或数量超限', 400)
  const byId = new Map(storyboards.map((row) => [row.id, row]))
  const selected: typeof storyboards = []
  for (const id of ids) {
    const storyboard = byId.get(id)
    if (!storyboard) throw new OverseasError('INVALID_REMAKE_CONFIG', '分镜不属于当前集', 400)
    selected.push(storyboard)
  }
  return selected.sort((left, right) => left.storyboardNumber - right.storyboardNumber || left.id - right.id)
}

async function resolveGeneration(input: StartRemakeInput, scope: TranslationScope) {
  const requestedConfigId = input.config_id == null || input.config_id === '' ? null : positiveId(input.config_id)
  const config = requestedConfigId ? await getConfigById(requestedConfigId, scope.userId, scope.workspaceId) : await getActiveConfig('video', scope.userId, scope.workspaceId)
  if (!config) throw new Error('未配置视频模型，请先到「设置」页添加并启用 AI 服务')
  if (requestedConfigId) {
    const [row] = await db.select({ serviceType: schema.aiServiceConfigs.serviceType }).from(schema.aiServiceConfigs)
      .where(eq(schema.aiServiceConfigs.id, requestedConfigId)).limit(1)
    if (row?.serviceType !== 'video') throw new OverseasError('INVALID_REMAKE_CONFIG', '所选配置不是视频模型', 400)
  }
  const configId = config.configId ?? requestedConfigId
  const model = typeof input.model === 'string' && input.model.trim() ? input.model.trim() : config.model
  if (!model || (config.models?.length && !config.models.includes(model))) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '重制模型不属于所选视频配置', 400)
  }
  const duration = input.duration == null ? 5 : Number(input.duration)
  if (!Number.isFinite(duration) || duration <= 0 || duration > 600) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '视频时长必须大于 0 且不超过 600 秒', 400)
  }
  const aspectRatio = typeof input.aspect_ratio === 'string' ? input.aspect_ratio.trim() : '16:9'
  const resolution = typeof input.resolution === 'string' && input.resolution.trim() ? input.resolution.trim() : '720p'
  if (!ASPECT_RATIOS.has(aspectRatio) || !RESOLUTIONS.has(resolution)) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '视频比例或分辨率不支持', 400)
  }
  return { aiConfig: config, generation: { configId, model, duration: Math.round(duration * 100) / 100, aspectRatio, resolution } }
}

export async function prepareRemakeGeneration(scope: TranslationScope, input: StartRemakeInput) {
  const stored = await getRemakeConfig(scope)
  if (!stored) throw new OverseasError('INVALID_REMAKE_CONFIG', '请先保存重制配置', 400)
  const initial = await validateRemakeConfig(scope, stored)
  const selected = selectedShotIds(input, initial.config, initial.storyboards)
  const configured = new Map(initial.config.shots.map((shot) => [shot.storyboard_id, shot]))
  const snapshot = parseRemakeConfig({
    ...initial.config,
    shots: selected.map((row) => configured.get(row.id) || defaultShot(row.id)),
  })
  const validated = await validateRemakeConfig(scope, snapshot)
  const resolved = await resolveGeneration(input, scope)
  for (const storyboard of selected) {
    if (!storyboard.videoUrl) throw new OverseasError('INVALID_REMAKE_CONFIG', `分镜 ${storyboard.storyboardNumber} 尚无可用视频`, 409)
    resolveRemakeVideo(scope, storyboard.videoUrl)
    await buildShotRemakePrompt(scope, storyboard, validated.config, validated.style.prompt)
  }
  const estimate = await estimateRemakeCost({
    provider: resolved.aiConfig.provider, model: resolved.generation.model,
    durations: selected.map(() => resolved.generation.duration),
    userId: pricingUserId(await resolveWorkspaceAttribution(scope), scope.userId),
  })
  return { ...resolved, config: validated.config, stylePrompt: validated.style.prompt, selected, estimate }
}

export async function startEpisodeRemake(scope: TranslationScope, input: StartRemakeInput) {
  const [active] = await db.select({ id: schema.sysTask.id, status: schema.sysTask.status }).from(schema.sysTask).where(and(
    eq(schema.sysTask.episodeId, scope.episodeId), eq(schema.sysTask.userId, scope.userId),
    eq(schema.sysTask.type, 'remake'), eq(schema.sysTask.status, 'processing'),
  )).limit(1)
  if (active) return { started: false, task_id: active.id, status: active.status }
  const prepared = await prepareRemakeGeneration(scope, input)
  const costSnapshot = confirmRemakeCost(input, prepared.estimate)
  const locked = await withNonMediaTaskLock<number>(
    scope.episodeId, scope.userId, 'remake', () => true,
    async (tx) => {
      const validated = await validateRemakeConfig(scope, prepared.config, tx)
      const byId = new Map(validated.storyboards.map((row) => [row.id, row]))
      for (const storyboard of prepared.selected) {
        const current = byId.get(storyboard.id)
        if (!current?.videoUrl) throw new OverseasError('INVALID_REMAKE_CONFIG', '源分镜视频已变化', 409)
        resolveRemakeVideo(scope, current.videoUrl)
      }
      return createNonMediaTask({
        type: 'remake', userId: scope.userId, workspaceId: scope.workspaceId ?? undefined,
        dramaId: scope.dramaId, episodeId: scope.episodeId,
        provider: prepared.aiConfig.provider, model: prepared.generation.model,
        params: {
          version: 1, config: prepared.config, stylePrompt: prepared.stylePrompt,
          shotIds: prepared.selected.map((row) => row.id), childTaskIds: [], nextIndex: 0,
          failures: [], generation: prepared.generation, costSnapshot,
        },
      }, tx)
    },
  )
  if (locked.existing) return { started: false, task_id: locked.existing.id, status: locked.existing.status }
  const taskId = locked.value!
  void runRemakeTask(taskId, scope.userId).catch(async (err) => {
    logTaskError('RemakeTask', 'launch-failed', { taskId, error: (err as Error).message })
    await finishNonMediaTask(taskId, 'failed', (err as Error).message)
  })
  return { started: true, task_id: taskId, status: 'processing', estimate: costSnapshot }
}
