/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** 签名媒体实时鉴权：用户、membership 版本、项目授权与 access_version 均复核。 */
import { and, eq, isNull } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { verifyMediaToken, type MediaSignatureClaims } from '../utils/media-signature.js'
import { thumbPathFor } from '../utils/storage-core.js'
import { posterPathFor } from '../utils/video-poster.js'
import { getProjectForActor, ProjectAccessError } from './project-access.js'
import { normalizePrivateMediaPath, resolveRegisteredMediaFile } from './media-registry.js'
import type { AuthUser } from './auth.js'
import type { ProjectActor, WorkspaceContext } from '../utils/workspace-scope.js'

export class MediaAccessError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function liveActor(claims: MediaSignatureClaims): Promise<ProjectActor> {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, claims.uid)).limit(1)
  if (!user || user.status !== 'active') throw new MediaAccessError(401, '账号不可用')
  const [row] = await db.select({
    id: schema.workspaces.id,
    type: schema.workspaces.type,
    name: schema.workspaces.name,
    role: schema.workspaceMemberships.role,
    version: schema.workspaceMemberships.version,
  }).from(schema.workspaces)
    .innerJoin(schema.workspaceMemberships, eq(schema.workspaceMemberships.workspaceId, schema.workspaces.id))
    .where(and(
      eq(schema.workspaces.id, claims.wid),
      eq(schema.workspaceMemberships.userId, claims.uid),
      eq(schema.workspaceMemberships.status, 'active'),
      eq(schema.workspaces.status, 'active'),
    )).limit(1)
  if (!row || row.version !== claims.mv) throw new MediaAccessError(403, '工作室权限已失效')
  const workspace: WorkspaceContext = {
    id: row.id,
    type: row.type === 'personal' ? 'personal' : 'team',
    name: row.name,
    role: row.role as WorkspaceContext['role'],
    membershipVersion: row.version,
  }
  const authUser: AuthUser = {
    id: user.id,
    username: user.username,
    role: user.role as 'user' | 'admin',
    nickname: user.nickname,
    aiCallEnabled: user.aiCallEnabled !== false,
    tokenVersion: user.tokenVersion || 0,
    workspaceId: workspace.id,
    membershipVersion: workspace.membershipVersion,
  }
  return { user: authUser, workspace }
}

async function authorizeProject(actor: ProjectActor, claims: MediaSignatureClaims, media: typeof schema.mediaObjects.$inferSelect) {
  if (!media.dramaId) {
    if (claims.pid !== 0 || claims.pv !== 0) throw new MediaAccessError(403, '媒体签名范围不匹配')
    return
  }
  if (claims.pid !== media.dramaId) throw new MediaAccessError(403, '媒体签名项目不匹配')
  try {
    const project = await getProjectForActor(actor, media.dramaId, 'view')
    if ((project.accessVersion || 0) !== claims.pv) throw new MediaAccessError(403, '项目授权已变更')
  } catch (err) {
    if (err instanceof MediaAccessError) throw err
    if (err instanceof ProjectAccessError) throw new MediaAccessError(err.status, err.message)
    throw err
  }
  if (media.episodeId) {
    const [episode] = await db.select({ dramaId: schema.episodes.dramaId, deletedAt: schema.episodes.deletedAt })
      .from(schema.episodes).where(eq(schema.episodes.id, media.episodeId)).limit(1)
    if (!episode || episode.deletedAt || episode.dramaId !== media.dramaId) throw new MediaAccessError(404, '媒体不存在')
  }
}

async function variantMedia(media: typeof schema.mediaObjects.$inferSelect, variant: string) {
  if (variant === 'original') return media
  if (variant !== 'thumb' && variant !== 'poster') throw new MediaAccessError(400, '媒体变体无效')
  const derivedPath = variant === 'thumb' ? thumbPathFor(media.path) : posterPathFor(media.path)
  const rel = normalizePrivateMediaPath(derivedPath)
  if (!rel) throw new MediaAccessError(404, '派生媒体不存在')
  const [derived] = await db.select().from(schema.mediaObjects).where(and(
    eq(schema.mediaObjects.path, rel), eq(schema.mediaObjects.workspaceId, media.workspaceId), isNull(schema.mediaObjects.deletedAt),
  )).limit(1)
  if (!derived || derived.dramaId !== media.dramaId) throw new MediaAccessError(404, '派生媒体不存在')
  return derived
}

export async function readSignedMedia(mediaId: number, token: string, variant = 'original') {
  if (!Number.isInteger(mediaId) || mediaId <= 0) throw new MediaAccessError(404, '媒体不存在')
  const claims = verifyMediaToken(token)
  if (!claims || claims.mid !== mediaId) throw new MediaAccessError(403, '媒体签名无效或已过期')
  const [media] = await db.select().from(schema.mediaObjects).where(and(
    eq(schema.mediaObjects.id, mediaId), isNull(schema.mediaObjects.deletedAt),
  )).limit(1)
  if (!media || media.workspaceId !== claims.wid) throw new MediaAccessError(404, '媒体不存在')
  const actor = await liveActor(claims)
  await authorizeProject(actor, claims, media)
  const target = await variantMedia(media, variant)
  const file = await resolveRegisteredMediaFile(target.path).catch(() => null)
  if (!file || file.size !== target.sizeBytes) throw new MediaAccessError(404, '媒体文件不存在')
  return { ...file, mimeType: target.mimeType }
}
