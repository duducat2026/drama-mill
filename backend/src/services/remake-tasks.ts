/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 重制任务 DTO：父批次、子视频、源/新路径与当前应用状态。 */
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { parseTaskParams } from './generation-shared.js'
import { parseRemakeTaskParams } from './remake-protocol.js'
import type { TranslationScope } from './translate-crud.js'
import { posterPathFor } from '../utils/video-poster.js'

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null
}

function numberOrNull(value: unknown): number | null {
  if (value == null || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export async function listRemakeTasks(scope: TranslationScope) {
  const parents = await db.select({
    id: schema.sysTask.id, status: schema.sysTask.status, provider: schema.sysTask.provider,
    model: schema.sysTask.model, params: schema.sysTask.params, errorMsg: schema.sysTask.errorMsg,
    createdAt: schema.sysTask.createdAt, updatedAt: schema.sysTask.updatedAt, completedAt: schema.sysTask.completedAt,
  }).from(schema.sysTask).where(and(
    eq(schema.sysTask.userId, scope.userId), eq(schema.sysTask.dramaId, scope.dramaId),
    eq(schema.sysTask.episodeId, scope.episodeId), eq(schema.sysTask.type, 'remake'),
  )).orderBy(desc(schema.sysTask.createdAt)).limit(20)

  const parsedParents = parents.map((parent) => {
    try { return { parent, params: parseRemakeTaskParams(parent.params) } }
    catch { return { parent, params: null } }
  })
  const childIds = [...new Set(parsedParents.flatMap((item) => item.params?.childTaskIds || []))]
  const children = childIds.length ? await db.select({
    id: schema.sysTask.id, storyboardId: schema.sysTask.storyboardId, status: schema.sysTask.status,
    provider: schema.sysTask.provider, model: schema.sysTask.model, params: schema.sysTask.params,
    localPath: schema.sysTask.localPath, errorMsg: schema.sysTask.errorMsg,
    createdAt: schema.sysTask.createdAt, updatedAt: schema.sysTask.updatedAt, completedAt: schema.sysTask.completedAt,
  }).from(schema.sysTask).where(and(
    eq(schema.sysTask.userId, scope.userId), eq(schema.sysTask.dramaId, scope.dramaId),
    eq(schema.sysTask.episodeId, scope.episodeId), eq(schema.sysTask.type, 'video'),
    inArray(schema.sysTask.id, childIds),
  )) : []
  const childById = new Map(children.map((child) => [child.id, child]))
  const storyboardIds = [...new Set(children.map((child) => child.storyboardId).filter((id): id is number => !!id))]
  const storyboards = storyboardIds.length ? await db.select({
    id: schema.storyboards.id, videoUrl: schema.storyboards.videoUrl,
  }).from(schema.storyboards).where(and(
    eq(schema.storyboards.episodeId, scope.episodeId), isNull(schema.storyboards.deletedAt),
    inArray(schema.storyboards.id, storyboardIds),
  )) : []
  const currentByStoryboard = new Map(storyboards.map((row) => [row.id, row.videoUrl]))

  return parsedParents.map(({ parent, params }) => {
    if (!params) return {
      id: parent.id, status: parent.status, provider: parent.provider, model: parent.model,
      error_msg: parent.errorMsg, invalid_params: true, children: [],
      created_at: parent.createdAt, updated_at: parent.updatedAt, completed_at: parent.completedAt,
    }
    const childDtos = params.childTaskIds.map((childId) => {
      const child = childById.get(childId)
      if (!child) return { id: childId, status: 'missing', storyboard_id: null }
      const remake = objectValue(parseTaskParams(child.params).u5Remake)
      const storyboardId = numberOrNull(remake.storyboardId) ?? child.storyboardId
      const sourceVideoUrl = text(remake.sourceVideoUrl)
      const newVideoUrl = child.localPath
      const currentVideoUrl = storyboardId ? currentByStoryboard.get(storyboardId) ?? null : null
      const applied = !!newVideoUrl && currentVideoUrl === newVideoUrl
      return {
        id: child.id, storyboard_id: storyboardId, status: child.status,
        provider: child.provider, model: child.model, error_msg: child.errorMsg,
        source_video_url: sourceVideoUrl, source_video_model: text(remake.sourceVideoModel),
        source_duration: numberOrNull(remake.sourceDuration), source_updated_at: text(remake.sourceUpdatedAt),
        source_poster_path: sourceVideoUrl ? posterPathFor(sourceVideoUrl) : null,
        new_video_url: newVideoUrl, new_poster_path: newVideoUrl ? posterPathFor(newVideoUrl) : null,
        current_video_url: currentVideoUrl, applied,
        can_apply: child.status === 'completed' && !!newVideoUrl && !applied,
        can_restore: child.status === 'completed' && !!sourceVideoUrl && applied,
        created_at: child.createdAt, updated_at: child.updatedAt, completed_at: child.completedAt,
      }
    })
    return {
      id: parent.id, status: parent.status, provider: parent.provider, model: parent.model,
      target_lang: params.config.target_lang, style_value: params.config.style_value,
      remake_mode: params.config.remake_mode, shot_ids: params.shotIds, child_task_ids: params.childTaskIds,
      next_index: params.nextIndex, progress: { completed: params.nextIndex, total: params.shotIds.length },
      cost_snapshot: params.costSnapshot, failures: params.failures, summary: params.summary || null,
      error_msg: parent.errorMsg, children: childDtos,
      created_at: parent.createdAt, updated_at: parent.updatedAt, completed_at: parent.completedAt,
    }
  })
}
