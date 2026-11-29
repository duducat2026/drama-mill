/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import { createHash, randomUUID } from 'crypto'
import { createReadStream } from 'fs'
import { realpath, stat } from 'fs/promises'
import path from 'path'
import { and, eq, isNull, or } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { categoryDir, extToContentType, getAbsolutePath } from '../utils/storage.js'
import { OpenApiError } from './open-api-errors.js'
import type { OpenJobRow } from './open-api-dto.js'
import type { OpenApiPrincipal } from './open-api-types.js'

const ALLOWED_EXT: Record<string, Set<string>> = {
  image: new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']),
  video: new Set(['.mp4', '.mov', '.webm', '.m4v']),
}

function jobScopeCondition(principal: OpenApiPrincipal) {
  if (principal.workspaceId == null) return isNull(schema.openJobs.workspaceId)
  return principal.workspaceType === 'personal'
    ? or(eq(schema.openJobs.workspaceId, principal.workspaceId), isNull(schema.openJobs.workspaceId))!
    : eq(schema.openJobs.workspaceId, principal.workspaceId)
}

function isWithin(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

async function safeOutputPath(localPath: string, kind: string, userId: number) {
  const category = kind === 'image' ? 'images' : 'videos'
  const prefix = `static/${category}/${userId}/`
  if (path.isAbsolute(localPath) || !localPath.startsWith(prefix) || localPath.split('/').includes('..')) {
    throw new OpenApiError('OUTPUT_NOT_FOUND', '产物不存在', 404)
  }
  const extension = path.extname(localPath).toLowerCase()
  if (!ALLOWED_EXT[kind]?.has(extension)) throw new OpenApiError('OUTPUT_NOT_FOUND', '产物不存在', 404)
  try {
    const root = await realpath(categoryDir(category))
    const absolute = await realpath(getAbsolutePath(localPath))
    if (!isWithin(root, absolute) || !isWithin(path.join(root, String(userId)), absolute)) {
      throw new OpenApiError('OUTPUT_NOT_FOUND', '产物不存在', 404)
    }
    const info = await stat(absolute)
    if (!info.isFile() || info.size <= 0) throw new OpenApiError('OUTPUT_NOT_FOUND', '产物不存在', 404)
    return { absolute, size: info.size, mimeType: extToContentType(extension) }
  } catch (err) {
    if (err instanceof OpenApiError) throw err
    throw new OpenApiError('OUTPUT_NOT_FOUND', '产物不存在', 404)
  }
}

async function sha256File(absolute: string): Promise<string> {
  const hash = createHash('sha256')
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(absolute)
    stream.on('data', chunk => hash.update(chunk))
    stream.on('end', resolve)
    stream.on('error', reject)
  })
  return hash.digest('hex')
}

export async function registerOpenOutput(job: OpenJobRow, localPath: string | null) {
  if (!localPath) throw new OpenApiError('OUTPUT_NOT_READY', '产物文件尚未就绪', 409)
  const file = await safeOutputPath(localPath, job.kind, job.userId)
  const sha256 = await sha256File(file.absolute)
  return db.transaction(async tx => {
    const [locked] = await tx.select().from(schema.openJobs).where(eq(schema.openJobs.id, job.id)).for('update')
    if (!locked || ['succeeded', 'failed'].includes(locked.status)) {
      const [existing] = await tx.select().from(schema.openOutputs).where(eq(schema.openOutputs.jobId, job.id))
      return existing || null
    }
    const [existing] = await tx.select().from(schema.openOutputs).where(eq(schema.openOutputs.jobId, job.id))
    if (existing) return existing
    const outputId = randomUUID()
    const result = await tx.insert(schema.openOutputs).values({
      jobId: job.id,
      outputId,
      userId: job.userId,
      kind: job.kind,
      mimeType: file.mimeType,
      sizeBytes: file.size,
      sha256,
      localPath,
      createdAt: now(),
    })
    const id = Number((result[0] as { insertId?: number }).insertId)
    const [created] = await tx.select().from(schema.openOutputs).where(eq(schema.openOutputs.id, id))
    return created
  })
}

export async function getOwnedOpenOutput(principal: OpenApiPrincipal, jobId: string, outputId: string) {
  const ownership = principal.apiKeyId == null
    ? isNull(schema.openJobs.apiKeyId)
    : eq(schema.openJobs.apiKeyId, principal.apiKeyId)
  const [row] = await db.select({ output: schema.openOutputs, job: schema.openJobs })
    .from(schema.openOutputs)
    .innerJoin(schema.openJobs, eq(schema.openJobs.id, schema.openOutputs.jobId))
    .where(and(
      eq(schema.openJobs.jobId, jobId),
      eq(schema.openJobs.userId, principal.userId),
      eq(schema.openJobs.source, principal.source),
      jobScopeCondition(principal),
      ownership,
      eq(schema.openOutputs.outputId, outputId),
    ))
  if (!row) throw new OpenApiError('OUTPUT_NOT_FOUND', '产物不存在', 404)
  return row
}

export async function readOwnedOpenOutput(principal: OpenApiPrincipal, jobId: string, outputId: string) {
  const row = await getOwnedOpenOutput(principal, jobId, outputId)
  const file = await safeOutputPath(row.output.localPath, row.output.kind, row.output.userId)
  return { ...row, ...file }
}
