/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { and, asc, eq, inArray } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { failOpenJob } from './open-api-jobs.js'
import { insertTerminalEvent } from './open-api-events.js'
import { OpenApiError } from './open-api-errors.js'
import { openOutputGraceMs, outputWaitExpired } from './open-api-output-policy.js'
import { registerOpenOutput } from './open-api-outputs.js'
import type { OpenJobRow } from './open-api-dto.js'
import type { SysTaskRecord } from './generation.js'

function safeFailureMessage(raw: string | null): string {
  const message = raw || ''
  if (/模型调用已关闭|AI_CALL_DISABLED/i.test(message)) return '模型调用已关闭'
  if (/content|审核/i.test(message)) return '内容未通过审核，请调整提示词或参考素材'
  if (/timeout|超时/i.test(message)) return '生成超时，请稍后重试'
  if (/model|配置/i.test(message)) return '模型配置无效或当前不可用'
  return '生成失败，请检查模型配置、提示词或稍后重试'
}

async function succeedOpenJob(job: OpenJobRow, task: SysTaskRecord) {
  const [existing] = await db.select().from(schema.openOutputs).where(eq(schema.openOutputs.jobId, job.id))
  const output = existing || await registerOpenOutput(job, task.localPath)
  if (!output) return
  await db.transaction(async tx => {
    const [locked] = await tx.select().from(schema.openJobs).where(eq(schema.openJobs.id, job.id)).for('update')
    if (!locked || ['succeeded', 'failed'].includes(locked.status)) return
    if (locked.taskId != null && locked.taskId !== task.id) return
    const timestamp = now()
    const succeeded: OpenJobRow = {
      ...locked,
      status: 'succeeded',
      provider: task.provider || locked.provider,
      model: task.model || locked.model,
      errorCode: null,
      errorMessage: null,
      updatedAt: timestamp,
      completedAt: task.completedAt || timestamp,
    }
    await tx.update(schema.openJobs).set({
      status: 'succeeded',
      provider: succeeded.provider,
      model: succeeded.model,
      errorCode: null,
      errorMessage: null,
      updatedAt: timestamp,
      completedAt: succeeded.completedAt,
    }).where(eq(schema.openJobs.id, job.id))
    const outputs = await tx.select().from(schema.openOutputs).where(eq(schema.openOutputs.jobId, job.id))
    await insertTerminalEvent(tx, succeeded, outputs)
  })
}

export async function syncOpenJobTask(job: OpenJobRow, task: SysTaskRecord) {
  if (['succeeded', 'failed'].includes(job.status)) return
  if (job.taskId != null && job.taskId !== task.id) return
  if (task.status === 'completed') {
    try {
      await succeedOpenJob(job, task)
    } catch (err) {
      if (err instanceof OpenApiError && ['OUTPUT_NOT_FOUND', 'OUTPUT_NOT_READY'].includes(err.code)) {
        const graceMs = openOutputGraceMs()
        if (outputWaitExpired(task.completedAt || task.updatedAt, Date.now(), graceMs)) {
          await failOpenJob(job.id, 'OUTPUT_UNAVAILABLE', '生成已完成，但产物文件不可用或已失效', task.id)
        }
        return
      }
      console.error('[open-api-sync] 产物登记失败:', job.jobId, (err as Error).message)
    }
    return
  }
  if (task.status === 'failed') {
    await failOpenJob(job.id, 'GENERATION_FAILED', safeFailureMessage(task.errorMsg), task.id)
    return
  }
  if (['processing', 'polling', 'pending'].includes(task.status || '') &&
      (job.status !== 'running' || job.provider !== task.provider || job.model !== task.model)) {
    await db.update(schema.openJobs).set({
      status: 'running', provider: task.provider, model: task.model, updatedAt: now(),
    }).where(and(eq(schema.openJobs.id, job.id), eq(schema.openJobs.status, job.status)))
  }
}

export async function syncOpenJobsOnce() {
  const jobs = await db.select().from(schema.openJobs).where(inArray(
    schema.openJobs.status, ['queued', 'dispatching', 'running'],
  )).orderBy(asc(schema.openJobs.id)).limit(100)
  const taskIds = jobs.map(job => job.taskId).filter((id): id is number => id != null)
  if (!taskIds.length) return
  const tasks = await db.select().from(schema.sysTask).where(inArray(schema.sysTask.id, taskIds))
  const byId = new Map(tasks.map(task => [task.id, task]))
  for (const job of jobs) {
    const task = job.taskId == null ? undefined : byId.get(job.taskId)
    if (task) await syncOpenJobTask(job, task)
  }
}

let syncTimer: NodeJS.Timeout | null = null
let syncing = false

async function tick() {
  if (syncing) return
  syncing = true
  try {
    await syncOpenJobsOnce()
  } catch (err) {
    console.error('[open-api-sync] 同步失败:', (err as Error).message)
  } finally {
    syncing = false
  }
}

export function startOpenJobSyncWorker() {
  if (syncTimer) return
  const interval = Math.max(500, Number(process.env.OPEN_JOB_SYNC_INTERVAL_MS || 2000))
  void tick()
  syncTimer = setInterval(tick, interval)
  syncTimer.unref()
}

export function stopOpenJobSyncWorker() {
  if (syncTimer) clearInterval(syncTimer)
  syncTimer = null
}
