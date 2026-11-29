/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 应用/恢复：事务锁分镜，校验视频任务与源快照，以 expected_video_url 乐观写回。 */
import { and, eq, isNull } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { parseTaskParams } from './generation-shared.js'
import { OverseasError } from './overseas-errors.js'
import { resolveRemakeVideo } from './remake-paths.js'
import type { TranslationScope } from './translate-crud.js'

export type RemakeApplyAction = 'apply' | 'restore'

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function expectedVideoUrl(input: { expected_video_url?: unknown }): string | null {
  if (!Object.prototype.hasOwnProperty.call(input, 'expected_video_url')) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '缺少 expected_video_url', 400)
  }
  const value = input.expected_video_url
  if (value === null) return null
  if (typeof value !== 'string' || !value.trim()) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', 'expected_video_url 必须是路径或 null', 400)
  }
  return value.trim()
}

function positiveId(value: unknown): number | null {
  const id = Number(value)
  return Number.isInteger(id) && id > 0 ? id : null
}

function durationOrNull(value: unknown): number | null {
  if (value == null || value === '') return null
  const duration = Number(value)
  return Number.isFinite(duration) && duration > 0 ? Math.round(duration) : null
}

export async function applyRemakeVideo(
  scope: TranslationScope,
  taskId: number,
  action: RemakeApplyAction,
  input: { expected_video_url?: unknown },
) {
  const expected = expectedVideoUrl(input)
  return db.transaction(async (tx) => {
    const [task] = await tx.select().from(schema.sysTask).where(and(
      eq(schema.sysTask.id, taskId), eq(schema.sysTask.userId, scope.userId),
      eq(schema.sysTask.dramaId, scope.dramaId), eq(schema.sysTask.episodeId, scope.episodeId),
      eq(schema.sysTask.type, 'video'),
    )).limit(1)
    if (!task) throw new OverseasError('TASK_NOT_FOUND', '重制视频任务不存在', 404)
    if (task.status !== 'completed') throw new OverseasError('INVALID_REMAKE_CONFIG', '视频任务尚未完成', 409)
    const params = parseTaskParams(task.params)
    const remake = objectValue(params.u5Remake)
    const storyboardId = positiveId(remake.storyboardId)
    if (!storyboardId || storyboardId !== task.storyboardId || !positiveId(remake.parentTaskId)) {
      throw new OverseasError('INVALID_REMAKE_CONFIG', '任务不是有效的重制子任务', 409)
    }
    const sourceVideoUrl = typeof remake.sourceVideoUrl === 'string' ? remake.sourceVideoUrl : ''
    if (!sourceVideoUrl) throw new OverseasError('INVALID_REMAKE_CONFIG', '重制任务缺少源视频快照', 409)

    const [storyboard] = await tx.select().from(schema.storyboards).where(and(
      eq(schema.storyboards.id, storyboardId), eq(schema.storyboards.episodeId, scope.episodeId),
      isNull(schema.storyboards.deletedAt),
    )).for('update').limit(1)
    if (!storyboard) throw new OverseasError('TASK_NOT_FOUND', '分镜不存在或不属于当前集', 404)
    if ((storyboard.videoUrl ?? null) !== expected) {
      throw new OverseasError('EXPECTED_VIDEO_CHANGED', '分镜视频已变化，请刷新后重试', 409, {
        current_video_url: storyboard.videoUrl ?? null,
      })
    }

    let videoUrl: string
    let videoModel: string | null
    let duration: number | null
    if (action === 'apply') {
      if (!task.localPath) throw new OverseasError('INVALID_REMAKE_CONFIG', '视频任务结果文件缺失', 409)
      videoUrl = resolveRemakeVideo(scope, task.localPath).relativePath
      videoModel = task.model || null
      duration = durationOrNull(params.duration) ?? durationOrNull(remake.sourceDuration)
    } else {
      videoUrl = resolveRemakeVideo(scope, sourceVideoUrl).relativePath
      videoModel = typeof remake.sourceVideoModel === 'string' ? remake.sourceVideoModel : null
      duration = durationOrNull(remake.sourceDuration)
    }
    await tx.update(schema.storyboards).set({
      videoUrl, videoModel, duration, updatedAt: now(),
    }).where(eq(schema.storyboards.id, storyboardId))
    return {
      task_id: task.id, storyboard_id: storyboardId, action,
      video_url: videoUrl, video_model: videoModel, duration,
    }
  })
}
