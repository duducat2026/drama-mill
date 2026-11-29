/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 重制父任务：严格逐镜创建视频子任务，单镜失败继续并汇总。 */
import { and, eq, isNull } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { VIDEO_TASK_HARD_LIMIT_MS } from '../utils/rate-config.js'
import { logTaskError } from '../utils/task-logger.js'
import { generateVideo } from './generation-generate.js'
import { parseTaskParams, type SysTaskRecord } from './generation-shared.js'
import { finishNonMediaTask } from './nonmedia-task.js'
import { OverseasError } from './overseas-errors.js'
import { buildShotRemakePrompt } from './remake-prompt.js'
import { resolveRemakeVideo } from './remake-paths.js'
import type { TranslationScope } from './translate-crud.js'
import { resolveWorkspaceAttribution } from './workspace-attribution.js'
import {
  isTerminalRemakeTaskStatus, parseRemakeTaskParams,
  type RemakeTaskFailure, type RemakeTaskParams,
} from './remake-protocol.js'

const CHILD_WAIT_LIMIT_MS = VIDEO_TASK_HARD_LIMIT_MS + 60_000
const activeRunners = new Set<number>()
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function errorText(err: unknown): string {
  return ((err as Error)?.message || '重制失败').slice(0, 500)
}

async function updateParent(taskId: number, params: RemakeTaskParams): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [task] = await tx.select().from(schema.sysTask)
      .where(eq(schema.sysTask.id, taskId)).for('update')
    if (!task || task.status !== 'processing') return false
    const existing = parseTaskParams(task.params)
    const [result] = await tx.update(schema.sysTask).set({
      params: JSON.stringify({ ...existing, ...params }), updatedAt: now(),
    }).where(eq(schema.sysTask.id, taskId))
    return (result?.affectedRows ?? 0) > 0
  })
}

async function parentIsProcessing(taskId: number): Promise<boolean> {
  const [row] = await db.select({ status: schema.sysTask.status }).from(schema.sysTask)
    .where(eq(schema.sysTask.id, taskId)).limit(1)
  return row?.status === 'processing'
}

async function loadChild(scope: TranslationScope, parentTaskId: number, childTaskId: number, storyboardId: number) {
  const [child] = await db.select().from(schema.sysTask).where(and(
    eq(schema.sysTask.id, childTaskId), eq(schema.sysTask.userId, scope.userId),
    eq(schema.sysTask.dramaId, scope.dramaId), eq(schema.sysTask.episodeId, scope.episodeId),
    eq(schema.sysTask.type, 'video'),
  )).limit(1)
  if (!child) return null
  const remake = parseTaskParams(child.params).u5Remake
  if (!remake || remake.parentTaskId !== parentTaskId || remake.storyboardId !== storyboardId) return null
  return child
}

interface ChildWaitResult { stopped: boolean; child: SysTaskRecord | null }

async function waitForChild(
  scope: TranslationScope,
  parentTaskId: number,
  childTaskId: number,
  storyboardId: number,
): Promise<ChildWaitResult> {
  const startedAt = Date.now()
  for (;;) {
    if (!await parentIsProcessing(parentTaskId)) return { stopped: true, child: null }
    const child = await loadChild(scope, parentTaskId, childTaskId, storyboardId)
    if (!child) return { stopped: false, child: null }
    if (isTerminalRemakeTaskStatus(child.status)) return { stopped: false, child }
    if (Date.now() - startedAt >= CHILD_WAIT_LIMIT_MS) {
      await db.update(schema.sysTask).set({
        status: 'failed', errorMsg: '重制子任务等待超时', completedAt: now(), updatedAt: now(),
      }).where(and(eq(schema.sysTask.id, childTaskId), eq(schema.sysTask.status, 'processing')))
      return { stopped: false, child: { ...child, status: 'failed', errorMsg: '重制子任务等待超时' } }
    }
    await sleep(2000)
  }
}

function childFailure(child: SysTaskRecord | null, storyboardId: number, childTaskId: number): RemakeTaskFailure | null {
  if (!child) return { storyboard_id: storyboardId, task_id: childTaskId, error: '重制子任务不存在或归属不匹配' }
  if (child.status !== 'completed') {
    return { storyboard_id: storyboardId, task_id: childTaskId, error: child.errorMsg || '视频生成失败' }
  }
  if (!child.localPath) return { storyboard_id: storyboardId, task_id: childTaskId, error: '视频任务已完成但本地文件缺失' }
  try {
    resolveRemakeVideo({ userId: child.userId!, dramaId: child.dramaId!, episodeId: child.episodeId! }, child.localPath)
    return null
  } catch {
    return { storyboard_id: storyboardId, task_id: childTaskId, error: '视频任务结果文件不存在或已越出项目目录' }
  }
}

export async function runRemakeTask(taskId: number, userId: number): Promise<void> {
  if (activeRunners.has(taskId)) return
  const [task] = await db.select().from(schema.sysTask).where(and(
    eq(schema.sysTask.id, taskId), eq(schema.sysTask.userId, userId), eq(schema.sysTask.type, 'remake'),
  )).limit(1)
  if (!task || task.status !== 'processing') return
  if (activeRunners.has(taskId)) return
  activeRunners.add(taskId)
  try {
    const params = parseRemakeTaskParams(task.params)
    const attribution = await resolveWorkspaceAttribution({ workspaceId: task.workspaceId, userId })
    const scope = { userId, workspaceId: task.workspaceId, workspaceType: attribution.workspaceType, dramaId: task.dramaId!, episodeId: task.episodeId! }
    while (params.nextIndex < params.shotIds.length) {
      if (!await parentIsProcessing(taskId)) return
      const storyboardId = params.shotIds[params.nextIndex]
      let childTaskId: number | null = null
      try {
        const [storyboard] = await db.select().from(schema.storyboards).where(and(
          eq(schema.storyboards.id, storyboardId), eq(schema.storyboards.episodeId, scope.episodeId),
          isNull(schema.storyboards.deletedAt),
        )).limit(1)
        if (!storyboard?.videoUrl) throw new OverseasError('INVALID_REMAKE_CONFIG', '源分镜视频已缺失', 409)
        resolveRemakeVideo(scope, storyboard.videoUrl)
        const built = await buildShotRemakePrompt(scope, storyboard, params.config, params.stylePrompt)
        childTaskId = await generateVideo({
          storyboardId, dramaId: scope.dramaId, episodeId: scope.episodeId,
          prompt: built.prompt, model: params.generation.model,
          referenceMode: 'reference', referenceImageUrls: built.referenceImageUrls,
          referenceVideoUrls: [], referenceAudioUrls: [], generateAudio: false,
          duration: params.generation.duration, aspectRatio: params.generation.aspectRatio,
          resolution: params.generation.resolution, configId: params.generation.configId ?? undefined,
          userId, workspaceId: task.workspaceId ?? undefined, noBalance: true, applyShotTags: false, applyToStoryboard: false,
          resume: true,
          estimateUserPrice: params.costSnapshot.user_price == null
            ? undefined : Math.round((params.costSnapshot.user_price / params.shotIds.length) * 10000) / 10000,
          u5Remake: {
            parentTaskId: taskId, storyboardId, sourceVideoUrl: storyboard.videoUrl,
            costProvider: params.costSnapshot.provider,
            sourceVideoModel: storyboard.videoModel || null,
            sourceDuration: storyboard.duration || null, sourceUpdatedAt: storyboard.updatedAt,
          },
        })
        params.childTaskIds.push(childTaskId)
        if (!await updateParent(taskId, params)) return
      } catch (err) {
        params.failures.push({ storyboard_id: storyboardId, task_id: childTaskId, error: errorText(err) })
        params.nextIndex++
        if (!await updateParent(taskId, params)) return
        continue
      }

      if (childTaskId == null) {
        params.failures.push({ storyboard_id: storyboardId, task_id: null, error: '视频子任务创建失败' })
        params.nextIndex++
        if (!await updateParent(taskId, params)) return
        continue
      }
      const waited = await waitForChild(scope, taskId, childTaskId, storyboardId)
      if (waited.stopped) return
      const child = waited.child
      const failure = childFailure(child, storyboardId, childTaskId)
      if (failure) params.failures.push(failure)
      params.nextIndex++
      if (!await updateParent(taskId, params)) return
    }
    params.summary = {
      total: params.shotIds.length,
      completed: params.shotIds.length - params.failures.length,
      failed: params.failures.length,
    }
    if (!await updateParent(taskId, params)) return
    await finishNonMediaTask(taskId, 'completed', params.failures.length ? `${params.failures.length} 镜重制失败` : null)
  } catch (err) {
    logTaskError('RemakeTask', 'run-failed', { taskId, error: errorText(err) })
    await finishNonMediaTask(taskId, 'failed', errorText(err))
  } finally {
    activeRunners.delete(taskId)
  }
}
