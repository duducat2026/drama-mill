/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** API 响应附带私有媒体签名映射；绝对 /static URL 直接替换，业务相对路径保持原样。 */
import type { Context, Next } from 'hono'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { mediaContentPath, signMediaToken } from '../utils/media-signature.js'
import { privateStaticPath } from './media-registry.js'
import { accessibleDramaIds } from './project-access.js'
import { projectActor, workspacesEnabled, type ProjectActor } from '../utils/workspace-scope.js'
import { now } from '../utils/response.js'

function collectPaths(value: unknown, output: Set<string>, depth = 0): void {
  if (depth > 12) return
  if (typeof value === 'string') {
    const rel = privateStaticPath(value)
    if (rel) output.add(rel)
    return
  }
  if (!value || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const item of value) collectPaths(item, output, depth + 1)
    return
  }
  for (const item of Object.values(value as Record<string, unknown>)) {
    collectPaths(item, output, depth + 1)
  }
}

async function signedPaths(actor: ProjectActor, paths: Set<string>): Promise<Map<string, string>> {
  const output = new Map<string, string>()
  if (!paths.size || !actor.workspace) return output
  const rows = await db.select().from(schema.mediaObjects).where(and(
    inArray(schema.mediaObjects.path, [...paths]),
    eq(schema.mediaObjects.workspaceId, actor.workspace.id),
    isNull(schema.mediaObjects.deletedAt),
  ))
  const allowed = await accessibleDramaIds(actor, 'view')
  const projectIds = [...new Set(rows.map(row => row.dramaId).filter((id): id is number => id != null))]
  const projects = projectIds.length
    ? await db.select({ id: schema.dramas.id, accessVersion: schema.dramas.accessVersion })
      .from(schema.dramas).where(inArray(schema.dramas.id, projectIds))
    : []
  const versions = new Map(projects.map(project => [project.id, project.accessVersion || 0]))
  for (const row of rows) {
    if (row.dramaId && allowed && !allowed.has(row.dramaId)) continue
    const token = signMediaToken({
      mid: row.id,
      uid: actor.user.id,
      wid: actor.workspace.id,
      pid: row.dramaId ?? 0,
      mv: actor.workspace.membershipVersion,
      pv: row.dramaId ? versions.get(row.dramaId) ?? 0 : 0,
    })
    output.set(row.path, mediaContentPath(row.id, token))
  }
  return output
}

function rewriteAbsoluteUrls(value: unknown, urls: Map<string, string>, depth = 0): unknown {
  if (depth > 12) return value
  if (typeof value === 'string') {
    const rel = privateStaticPath(value)
    if (!rel || !value.startsWith('/')) return value
    return urls.get(rel) || ''
  }
  if (Array.isArray(value)) return value.map(item => rewriteAbsoluteUrls(item, urls, depth + 1))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => [key, rewriteAbsoluteUrls(item, urls, depth + 1)]))
  }
  return value
}

export async function mediaResponseMiddleware(c: Context, next: Next) {
  await next()
  if (!workspacesEnabled() || !c.res.headers.get('content-type')?.includes('application/json')) return
  const original = c.res
  const text = await original.clone().text()
  let json: any
  try { json = JSON.parse(text) } catch { return }
  const paths = new Set<string>()
  collectPaths(json?.data, paths)
  if (!paths.size) return
  const urls = await signedPaths(projectActor(c), paths)
  const data = rewriteAbsoluteUrls(json.data, urls)
  const headers = new Headers(original.headers)
  headers.delete('content-length')
  c.res = new Response(JSON.stringify({ ...json, data, media_urls: Object.fromEntries(urls) }), {
    status: original.status,
    statusText: original.statusText,
    headers,
  })
}

/** 媒体越权尝试只记录 ID 与原因，绝不记录签名 token。 */
export async function auditMediaDenial(c: Context, mediaId: number, reason: string) {
  try {
    await db.insert(schema.auditLogs).values({
      userId: null,
      workspaceId: null,
      username: null,
      role: null,
      method: 'GET',
      path: c.req.path,
      action: `media_access_denied:${mediaId}`,
      detail: JSON.stringify({ media_id: mediaId, reason }),
      ip: c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('x-real-ip') || '',
      status: 403,
      createdAt: now(),
    })
  } catch (err) {
    console.warn('[media] 越权审计写入失败:', (err as Error).message)
  }
}
