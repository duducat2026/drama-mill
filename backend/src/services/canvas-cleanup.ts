/*
 * Drama Mill — AI 短剧生成平台
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */
/** 画布删除级联清理：按 user_data 溯源生成作业，回收产物、派生文件与媒体登记。 */
import { rm } from 'node:fs/promises'
import { and, eq, isNull, or } from 'drizzle-orm'
import { schema } from '../db/index.js'
import { getAbsolutePath, thumbPathFor } from '../utils/storage-core.js'
import { normalizePrivateMediaPath } from '../utils/media-paths.js'
import { posterPathFor } from '../utils/video-poster.js'
import { CanvasError } from './canvas-errors.js'
import { markMediaDeleted } from './media-registry.js'
import type { CanvasPrincipal } from './canvas-service.js'
import type { WorkspaceDbTransaction } from './workspace-quota.js'

const ACTIVE_JOB_STATUSES = ['queued', 'dispatching', 'running']

function jobScope(principal: CanvasPrincipal) {
  if (principal.workspaceId == null) return isNull(schema.openJobs.workspaceId)
  return principal.workspaceType === 'personal'
    ? or(eq(schema.openJobs.workspaceId, principal.workspaceId), isNull(schema.openJobs.workspaceId))!
    : eq(schema.openJobs.workspaceId, principal.workspaceId)
}

function jobCanvasId(userDataJson: string | null): string {
  if (!userDataJson) return ''
  try {
    const data = JSON.parse(userDataJson) as { canvas_id?: unknown }
    return typeof data?.canvas_id === 'string' ? data.canvas_id : ''
  } catch { return '' }
}

/** 本画布的全部 playground 生成作业：绑定只保留每节点最新一次，历史重生成作业靠 user_data 溯源 */
export async function canvasJobs(tx: WorkspaceDbTransaction, principal: CanvasPrincipal, canvasId: string) {
  const rows = await tx.select({
    id: schema.openJobs.id, jobId: schema.openJobs.jobId,
    status: schema.openJobs.status, userDataJson: schema.openJobs.userDataJson,
  }).from(schema.openJobs).where(and(
    eq(schema.openJobs.userId, principal.userId),
    eq(schema.openJobs.source, 'playground'),
    isNull(schema.openJobs.apiKeyId),
    jobScope(principal),
  ))
  return rows.filter(row => jobCanvasId(row.userDataJson) === canvasId)
}

/** 删除拦截：作业运行中或绑定待提交时，删除会与产物落盘竞态，须先等终态 */
export function assertCanvasIdle(
  jobs: Array<{ status: string }>,
  bindings: Array<{ submissionState: string }>,
): void {
  if (jobs.some(job => ACTIVE_JOB_STATUSES.includes(job.status))
    || bindings.some(binding => binding.submissionState === 'pending')) {
    throw new CanvasError(409, 'CANVAS_BUSY', '画布仍有生成任务运行，请等待完成后再删除')
  }
}

/** 产物路径白名单：只回收本人 images/videos 目录下的文件，防止登记异常时越界删除 */
function ownedOutputPath(localPath: string, kind: string, userId: number): string | null {
  const rel = normalizePrivateMediaPath(localPath)
  if (!rel) return null
  const category = kind === 'image' ? 'images' : 'videos'
  return rel.startsWith(`static/${category}/${userId}/`) ? rel : null
}

/** 撤销媒体登记（工作室用量按活跃登记求和，配额随之释放）并物理删除；文件缺失静默跳过 */
export async function purgeCanvasOutputFiles(
  outputs: Array<{ localPath: string; kind: string }>, userId: number,
): Promise<void> {
  for (const output of outputs) {
    const rel = ownedOutputPath(output.localPath, output.kind, userId)
    if (!rel) continue
    const derived = output.kind === 'image' ? thumbPathFor(rel) : posterPathFor(rel)
    for (const target of [rel, derived]) {
      await markMediaDeleted(target).catch(() => {})
      await rm(getAbsolutePath(target), { force: true }).catch(() => {})
    }
  }
}