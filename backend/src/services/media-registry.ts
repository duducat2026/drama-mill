/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** U8 媒体登记：真实路径校验、工作室归属、SHA-256 与幂等写入。 */
import { createHash } from 'crypto'
import { createReadStream } from 'fs'
import { realpath, rm, stat } from 'fs/promises'
import path from 'path'
import { and, eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import {
  categoryDir, extToContentType, getAbsolutePath,
} from '../utils/storage-core.js'
import { resolveWorkspaceAttribution, type WorkspaceAttributionInput } from './workspace-attribution.js'
import { workspacesEnabled, type WorkspaceKind } from '../utils/workspace-scope.js'
import { normalizePrivateMediaPath } from '../utils/media-paths.js'
import { assertWorkspaceStorageAvailable, type WorkspaceDbTransaction } from './workspace-quota.js'

export { normalizePrivateMediaPath, privateStaticPath } from '../utils/media-paths.js'
export type MediaObjectRow = typeof schema.mediaObjects.$inferSelect

export interface MediaAttribution extends WorkspaceAttributionInput {
  episodeId?: number | null
}

export interface ResolvedMediaFile {
  absolute: string
  size: number
  mimeType: string
}

export interface MediaRegistrationOptions {
  allowOverQuota?: boolean
}

function contained(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

export async function resolveRegisteredMediaFile(relativePath: string): Promise<ResolvedMediaFile> {
  const rel = normalizePrivateMediaPath(relativePath)
  if (!rel) throw new Error('媒体路径无效')
  const category = rel.split('/')[1]
  try {
    const root = await realpath(categoryDir(category))
    const absolute = await realpath(getAbsolutePath(rel))
    if (!contained(root, absolute)) throw new Error('媒体路径越界')
    const info = await stat(absolute)
    if (!info.isFile()) throw new Error('媒体不是普通文件')
    return { absolute, size: info.size, mimeType: extToContentType(path.extname(absolute).toLowerCase()) }
  } catch {
    throw new Error('媒体文件不存在或不可访问')
  }
}

async function sha256File(absolute: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(absolute)) hash.update(chunk)
  return hash.digest('hex')
}

async function mediaAttribution(input: MediaAttribution): Promise<{ workspaceId: number; workspaceType: WorkspaceKind } | null> {
  const resolved = await resolveWorkspaceAttribution(input)
  if (resolved.workspaceId && resolved.workspaceType) {
    return { workspaceId: resolved.workspaceId, workspaceType: resolved.workspaceType }
  }
  if (workspacesEnabled() || !input.userId) return null
  const [personal] = await db.select({ id: schema.workspaces.id, type: schema.workspaces.type })
    .from(schema.workspaces).where(eq(schema.workspaces.personalUserId, input.userId)).limit(1)
  return personal ? { workspaceId: personal.id, workspaceType: 'personal' } : null
}

async function assertEpisode(episodeId: number | null | undefined, dramaId: number | null | undefined) {
  if (!episodeId) return
  const [episode] = await db.select({ dramaId: schema.episodes.dramaId, deletedAt: schema.episodes.deletedAt })
    .from(schema.episodes).where(eq(schema.episodes.id, episodeId)).limit(1)
  if (!episode || episode.deletedAt || (dramaId != null && episode.dramaId !== dramaId)) {
    throw new Error('媒体剧集与项目归属不匹配')
  }
}

interface PreparedMedia {
  rel: string
  file: ResolvedMediaFile | null
  sha256: string
  existed: boolean
  active: MediaObjectRow | null
}

type MediaWorkspaceAttribution = { workspaceId: number; workspaceType: WorkspaceKind }

async function prepareMedia(
  relativePath: string,
  input: MediaAttribution,
  attribution: MediaWorkspaceAttribution,
): Promise<PreparedMedia> {
  const rel = normalizePrivateMediaPath(relativePath)
  if (!rel) throw new Error('媒体路径无效')
  const [existing] = await db.select().from(schema.mediaObjects)
    .where(eq(schema.mediaObjects.path, rel)).limit(1)
  if (existing && !existing.deletedAt) {
    if (existing.workspaceId !== attribution.workspaceId || (input.dramaId != null && existing.dramaId !== input.dramaId)) {
      throw new Error('媒体路径已归属于其他工作室或项目')
    }
    return { rel, file: null, sha256: '', existed: true, active: existing }
  }
  const file = await resolveRegisteredMediaFile(rel)
  try {
    return { rel, file, sha256: await sha256File(file.absolute), existed: Boolean(existing), active: null }
  } catch (err) {
    if (!existing) await rm(file.absolute, { force: true }).catch(() => {})
    throw err
  }
}

async function registerPreparedMedia(
  tx: WorkspaceDbTransaction,
  prepared: PreparedMedia,
  input: MediaAttribution,
  attribution: MediaWorkspaceAttribution,
  options: MediaRegistrationOptions,
): Promise<MediaObjectRow> {
  if (prepared.active) return prepared.active
  const file = prepared.file!
  if (workspacesEnabled()) {
    await assertWorkspaceStorageAvailable(tx, attribution.workspaceId, file.size, options.allowOverQuota)
  }
  const [existing] = await tx.select().from(schema.mediaObjects)
    .where(eq(schema.mediaObjects.path, prepared.rel)).for('update')
  if (existing) {
    if (existing.workspaceId !== attribution.workspaceId || (input.dramaId != null && existing.dramaId !== input.dramaId)) {
      throw new Error('媒体路径已归属于其他工作室或项目')
    }
    if (!existing.deletedAt) return existing
    await tx.update(schema.mediaObjects).set({
      deletedAt: null,
      userId: input.userId ?? existing.userId,
      dramaId: input.dramaId ?? existing.dramaId,
      episodeId: input.episodeId ?? existing.episodeId,
      mimeType: file.mimeType,
      sizeBytes: file.size,
      sha256: prepared.sha256,
    }).where(eq(schema.mediaObjects.id, existing.id))
    const [restored] = await tx.select().from(schema.mediaObjects).where(eq(schema.mediaObjects.id, existing.id))
    if (!restored) throw new Error('媒体登记恢复失败')
    return restored
  }
  await tx.insert(schema.mediaObjects).values({
    workspaceId: attribution.workspaceId,
    userId: input.userId ?? null,
    dramaId: input.dramaId ?? null,
    episodeId: input.episodeId ?? null,
    path: prepared.rel,
    mimeType: file.mimeType,
    sizeBytes: file.size,
    sha256: prepared.sha256,
    createdAt: new Date().toISOString(),
  }).onDuplicateKeyUpdate({ set: { deletedAt: null } })
  const [created] = await tx.select().from(schema.mediaObjects).where(eq(schema.mediaObjects.path, prepared.rel)).limit(1)
  if (!created || created.workspaceId !== attribution.workspaceId) throw new Error('媒体登记归属冲突')
  return created
}

async function cleanupUnregisteredMedia(prepared: PreparedMedia[]): Promise<void> {
  for (const item of prepared) {
    if (item.existed || !item.file) continue
    const [row] = await db.select({ id: schema.mediaObjects.id }).from(schema.mediaObjects)
      .where(eq(schema.mediaObjects.path, item.rel)).limit(1).catch(() => [])
    if (!row) await rm(item.file.absolute, { force: true }).catch(() => {})
  }
}

export async function registerMediaFile(
  relativePath: string,
  input: MediaAttribution,
  options: MediaRegistrationOptions = {},
): Promise<MediaObjectRow | null> {
  const rows = await registerMediaFiles([relativePath], input, options)
  return rows[0] ?? null
}

/** 多文件产物同事务登记；任一失败回滚全部媒体行并清理本轮新建文件。 */
export async function registerMediaFiles(
  paths: Array<string | null | undefined>,
  input: MediaAttribution,
  options: MediaRegistrationOptions = {},
): Promise<MediaObjectRow[]> {
  const mediaPaths = paths.filter((mediaPath): mediaPath is string => Boolean(mediaPath))
  if (!mediaPaths.length) return []
  const attribution = await mediaAttribution(input)
  if (!attribution) {
    if (workspacesEnabled()) throw new Error('媒体缺少工作室归属')
    return []
  }
  await assertEpisode(input.episodeId, input.dramaId)
  const prepared: PreparedMedia[] = []
  try {
    for (const mediaPath of mediaPaths) prepared.push(await prepareMedia(mediaPath, input, attribution))
    return await db.transaction(async (tx) => {
      const rows: MediaObjectRow[] = []
      for (const item of prepared) rows.push(await registerPreparedMedia(tx, item, input, attribution, options))
      return rows
    })
  } catch (err) {
    await cleanupUnregisteredMedia(prepared)
    throw err
  }
}

export async function markMediaDeleted(relativePath: string | null | undefined): Promise<void> {
  const rel = normalizePrivateMediaPath(relativePath || '')
  if (!rel) return
  await db.update(schema.mediaObjects).set({ deletedAt: new Date().toISOString() })
    .where(and(eq(schema.mediaObjects.path, rel)))
}
