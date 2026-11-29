/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 非媒体任务原语：直接落 sys_task，绝不进入 image/video 执行队列。 */
import { and, eq } from 'drizzle-orm'
import { db, getInsertId, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { parseTaskParams, type SysTaskRecord } from './generation-shared.js'
import { reserveTaskUsage } from './workspace-task-budget.js'
import { transitionReservedTask } from './workspace-reservations.js'
import { resolveWorkspaceAttribution } from './workspace-attribution.js'
import { getResumeConfig, getResumeConfigById } from './ai.js'
import { workspacesEnabled } from '../utils/workspace-scope.js'

export type NonMediaTaskType = 'translate' | 'remake' | 'tts'
export type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0]

export interface NonMediaTaskInput {
  type: NonMediaTaskType
  userId: number
  workspaceId?: number
  dramaId: number
  episodeId: number
  storyboardId?: number
  provider?: string | null
  model?: string | null
  params: Record<string, unknown>
}

export async function createNonMediaTask(input: NonMediaTaskInput, executor: DbTransaction | typeof db = db): Promise<number> {
  const create = async (executor: DbTransaction): Promise<number> => {
    const ts = now()
    const attribution = await resolveWorkspaceAttribution(input)
    const params = await reserveTaskUsage(executor, attribution, {
      type: input.type,
      provider: input.provider,
      model: input.model,
      userId: input.userId,
      params: input.params,
    })
    const result = await executor.insert(schema.sysTask).values({
      type: input.type,
      userId: input.userId,
      workspaceId: attribution.workspaceId,
      dramaId: input.dramaId,
      episodeId: input.episodeId,
      storyboardId: input.storyboardId ?? null,
      provider: input.provider ?? null,
      model: input.model ?? null,
      prompt: '',
      params: JSON.stringify(params),
      status: 'processing',
      createdAt: ts,
      updatedAt: ts,
    })
    return getInsertId(result)
  }
  return executor === db ? db.transaction(create) : create(executor as DbTransaction)
}

export async function resolveNonMediaResumeConfig(
  type: 'text' | 'tts',
  task: SysTaskRecord,
  params: Record<string, any>,
  userId: number,
) {
  const attribution = await resolveWorkspaceAttribution({ workspaceId: task.workspaceId, userId })
  const config = params.configId
    ? await getResumeConfigById(Number(params.configId))
    : await getResumeConfig(type, userId, attribution.workspaceId)
  if (!config) return null
  if (workspacesEnabled() && attribution.workspaceType === 'team' && config.workspaceId !== attribution.workspaceId) return null
  return { config, attribution }
}

export interface NonMediaLockResult<T> {
  created: boolean
  existing: SysTaskRecord | null
  value: T | null
}

/** 锁 episode 行后检查同类活动任务；同集并发创建由 MySQL 行串行化。 */
export async function withNonMediaTaskLock<T>(
  episodeId: number,
  userId: number,
  type: NonMediaTaskType,
  matches: (params: Record<string, any>) => boolean,
  create: (tx: DbTransaction) => Promise<T>,
): Promise<NonMediaLockResult<T>> {
  return db.transaction(async (tx) => {
    const [episode] = await tx.select({ id: schema.episodes.id })
      .from(schema.episodes).where(eq(schema.episodes.id, episodeId)).for('update')
    if (!episode) throw new Error('集不存在')
    const active = await tx.select().from(schema.sysTask).where(and(
      eq(schema.sysTask.episodeId, episodeId),
      eq(schema.sysTask.userId, userId),
      eq(schema.sysTask.type, type),
      eq(schema.sysTask.status, 'processing'),
    ))
    const existing = active.find((row) => matches(parseTaskParams(row.params))) || null
    if (existing) return { created: false, existing, value: null }
    return { created: true, existing: null, value: await create(tx) }
  })
}

export async function finishNonMediaTask(
  taskId: number,
  status: 'completed' | 'failed',
  errorMsg: string | null = null,
): Promise<boolean> {
  const ts = now()
  return transitionReservedTask(taskId, 'processing', {
    status,
    errorMsg,
    updatedAt: ts,
    completedAt: ts,
  }, 'all')
}
