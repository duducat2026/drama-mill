/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { and, asc, desc, eq, inArray, isNull, lt, or } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { generateImage, generateVideo } from './generation.js'
import { prepareOpenRequest, assertPrecheckToken } from './open-api-precheck.js'
import { businessRequestHash } from './open-api-validation.js'
import { createOpenJobRecord } from './open-api-idempotency.js'
import { OpenApiError } from './open-api-errors.js'
import { insertTerminalEvent } from './open-api-events.js'
import { assertLocalReferenceOwnership } from './reference-ownership.js'
import { openJobDto, type OpenJobRow, type OpenJobUsage } from './open-api-dto.js'
import type { OpenApiPrincipal, OpenJobKind } from './open-api-types.js'

interface StoredDispatchRequest {
  kind: OpenJobKind
  prompt: string
  model?: string
  configId?: number | null
  params: Record<string, unknown>
}

function jobScopeCondition(principal: OpenApiPrincipal) {
  if (principal.workspaceId == null) return isNull(schema.openJobs.workspaceId)
  return principal.workspaceType === 'personal'
    ? or(eq(schema.openJobs.workspaceId, principal.workspaceId), isNull(schema.openJobs.workspaceId))!
    : eq(schema.openJobs.workspaceId, principal.workspaceId)
}

function stringList(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : undefined
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined
}

function usageDto(rows: Array<{ cost: number | null; priceMissing: boolean | null }>): OpenJobUsage | null {
  if (!rows.length) return null
  return {
    amount: rows.reduce((total, row) => total + Number(row.cost || 0), 0),
    currency: 'CNY',
    price_missing: rows.some(row => row.priceMissing),
  }
}

async function jobUsage(userId: number, jobIds: number[]): Promise<Map<number, OpenJobUsage | null>> {
  const result = new Map<number, OpenJobUsage | null>()
  if (!jobIds.length) return result
  const rows = await db.select({
    openJobId: schema.usageRecords.openJobId,
    cost: schema.usageRecords.cost,
    priceMissing: schema.usageRecords.priceMissing,
  }).from(schema.usageRecords).where(and(
    eq(schema.usageRecords.userId, userId),
    inArray(schema.usageRecords.openJobId, jobIds),
  ))
  for (const id of jobIds) {
    result.set(id, usageDto(rows.filter(row => row.openJobId === id)))
  }
  return result
}

async function findOpenJobTaskId(openJobId: number): Promise<number | null> {
  const [task] = await db.select({ id: schema.sysTask.id })
    .from(schema.sysTask)
    .where(eq(schema.sysTask.openJobId, openJobId))
    .orderBy(desc(schema.sysTask.id))
    .limit(1)
  return task?.id ?? null
}

async function createGenerationTask(job: OpenJobRow, request: StoredDispatchRequest): Promise<number> {
  const common = {
    prompt: request.prompt,
    model: request.model || job.model || undefined,
    configId: request.configId || undefined,
    userId: job.userId,
    workspaceId: job.workspaceId ?? undefined,
    source: job.source as 'open' | 'playground',
    openJobId: job.id,
    resume: true,
  }
  if (request.kind === 'image') {
    return generateImage({
      ...common,
      size: optionalString(request.params.size),
      referenceImages: stringList(request.params.reference_images),
    })
  }
  return generateVideo({
    ...common,
    referenceMode: 'reference',
    imageUrl: optionalString(request.params.image_url),
    firstFrameUrl: optionalString(request.params.first_frame_url),
    lastFrameUrl: optionalString(request.params.last_frame_url),
    referenceImageUrls: stringList(request.params.reference_image_urls),
    referenceVideoUrls: stringList(request.params.reference_video_urls),
    referenceAudioUrls: stringList(request.params.reference_audio_urls),
    generateAudio: request.params.generate_audio !== false,
    duration: Number(request.params.duration) || 5,
    aspectRatio: optionalString(request.params.aspect_ratio),
    resolution: optionalString(request.params.resolution),
    noBalance: true,
  })
}

export async function dispatchOpenJob(jobId: number): Promise<void> {
  const claimedAt = now()
  const [claim] = await db.update(schema.openJobs)
    .set({ status: 'dispatching', updatedAt: claimedAt })
    .where(and(eq(schema.openJobs.id, jobId), eq(schema.openJobs.status, 'queued'), isNull(schema.openJobs.taskId)))
  if (!(claim?.affectedRows > 0)) return
  const [job] = await db.select().from(schema.openJobs).where(eq(schema.openJobs.id, jobId))
  if (!job) return
  try {
    const request = JSON.parse(job.requestJson) as StoredDispatchRequest
    let taskId = await findOpenJobTaskId(job.id)
    if (taskId == null) {
      try {
        taskId = await createGenerationTask(job, request)
      } catch (err) {
        // createTask 落库后若日志/入队阶段异常，任务已经存在；收养它而不是再次付费生成。
        taskId = await findOpenJobTaskId(job.id)
        if (taskId == null) throw err
      }
    }
    await db.update(schema.openJobs)
      .set({ taskId, status: 'running', updatedAt: now() })
      .where(and(eq(schema.openJobs.id, jobId), eq(schema.openJobs.status, 'dispatching'), isNull(schema.openJobs.taskId)))
  } catch (err) {
    console.error('[open-api-job] 创建生成任务失败:', job.jobId, (err as Error).message)
    await failOpenJob(jobId, 'SUBMIT_FAILED', '创建生成任务失败，请检查模型配置后重试')
  }
}

export async function failOpenJob(jobId: number, code: string, message: string, expectedTaskId?: number) {
  await db.transaction(async tx => {
    const [job] = await tx.select().from(schema.openJobs).where(eq(schema.openJobs.id, jobId)).for('update')
    if (!job || ['succeeded', 'failed'].includes(job.status)) return
    if (expectedTaskId != null && job.taskId !== expectedTaskId) return
    const timestamp = now()
    const failed: OpenJobRow = {
      ...job,
      status: 'failed',
      errorCode: code,
      errorMessage: message.slice(0, 500),
      updatedAt: timestamp,
      completedAt: timestamp,
    }
    await tx.update(schema.openJobs).set({
      status: 'failed', errorCode: failed.errorCode, errorMessage: failed.errorMessage,
      updatedAt: timestamp, completedAt: timestamp,
    }).where(eq(schema.openJobs.id, jobId))
    await insertTerminalEvent(tx, failed, [])
  })
}

export async function submitOpenJob(principal: OpenApiPrincipal, kind: OpenJobKind, raw: unknown) {
  const prepared = await prepareOpenRequest(principal, kind, raw)
  await assertLocalReferenceOwnership(principal, prepared.request.params)
  assertPrecheckToken(principal, prepared.request)
  const requestHash = businessRequestHash(prepared.request)
  const { job } = await createOpenJobRecord(principal, prepared, requestHash)
  await dispatchOpenJob(job.id)
  return getOpenJob(principal, job.jobId)
}

export async function getOpenJob(principal: OpenApiPrincipal, jobId: string) {
  const ownership = principal.apiKeyId == null
    ? isNull(schema.openJobs.apiKeyId)
    : eq(schema.openJobs.apiKeyId, principal.apiKeyId)
  const [job] = await db.select().from(schema.openJobs).where(and(
    eq(schema.openJobs.jobId, jobId),
    eq(schema.openJobs.userId, principal.userId),
    eq(schema.openJobs.source, principal.source),
    jobScopeCondition(principal),
    ownership,
  ))
  if (!job) throw new OpenApiError('JOB_NOT_FOUND', '作业不存在', 404)
  const outputs = await db.select().from(schema.openOutputs)
    .where(eq(schema.openOutputs.jobId, job.id)).orderBy(asc(schema.openOutputs.createdAt))
  const usage = await jobUsage(principal.userId, [job.id])
  return openJobDto(job, outputs, usage.get(job.id) ?? null)
}

export async function listOpenJobs(principal: OpenApiPrincipal, limit = 50) {
  const ownership = principal.apiKeyId == null
    ? isNull(schema.openJobs.apiKeyId)
    : eq(schema.openJobs.apiKeyId, principal.apiKeyId)
  const jobs = await db.select().from(schema.openJobs).where(and(
    eq(schema.openJobs.userId, principal.userId),
    eq(schema.openJobs.source, principal.source),
    jobScopeCondition(principal),
    ownership,
  )).orderBy(desc(schema.openJobs.createdAt)).limit(Math.max(1, Math.min(limit, 100)))
  if (!jobs.length) return []
  const outputs = await db.select().from(schema.openOutputs)
    .where(inArray(schema.openOutputs.jobId, jobs.map(job => job.id)))
  const usage = await jobUsage(principal.userId, jobs.map(job => job.id))
  return jobs.map(job => openJobDto(job, outputs.filter(output => output.jobId === job.id), usage.get(job.id) ?? null))
}

export async function recoverPendingOpenJobs() {
  const staleBefore = new Date(Date.now() - 2 * 60_000).toISOString()
  await db.update(schema.openJobs).set({ status: 'queued', updatedAt: now() }).where(and(
    eq(schema.openJobs.status, 'dispatching'), isNull(schema.openJobs.taskId), lt(schema.openJobs.updatedAt, staleBefore),
  ))
  const jobs = await db.select({ id: schema.openJobs.id }).from(schema.openJobs).where(and(
    eq(schema.openJobs.status, 'queued'), isNull(schema.openJobs.taskId),
  )).orderBy(asc(schema.openJobs.createdAt)).limit(50)
  // 重启恢复可能遇到 sys_task 已插入但 task_id 尚未回写的崩溃窗口；dispatchOpenJob 会先收养已有任务。
  for (const job of jobs) await dispatchOpenJob(job.id)
}
