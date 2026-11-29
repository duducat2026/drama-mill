/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U4 薄路由：归属校验、参数/错误映射、ZIP 响应；业务逻辑留在 services。 */
import fs from 'node:fs'
import { Hono } from 'hono'
import { serverError, success } from '../utils/response.js'
import { OwnershipError } from '../services/ownership.js'
import { getEpisodeProjectForActor, ProjectAccessError } from '../services/project-access.js'
import { projectActor } from '../utils/workspace-scope.js'
import { EditError, assertLocalDraftRoot, safeDraftName } from '../services/edit-types.js'
import { OverseasError } from '../services/overseas-errors.js'
import { readEditProject, resolveEditProject, saveEditProject } from '../services/edit-project.js'
import { startEditRender } from '../services/edit-render.js'
import { buildJianyingDraft } from '../services/jianying-draft.js'
import { cleanupJianyingZip, createJianyingZip } from '../services/jianying-zip.js'
import type { JianyingVersion } from '../services/jianying-template.js'
import { logTaskError, logTaskStart, logTaskSuccess } from '../utils/task-logger.js'

const app = new Hono()

function episodeId(value: string): number {
  const id = Number(value)
  if (!Number.isInteger(id) || id <= 0) throw new EditError(400, '剧集 ID 格式错误')
  return id
}

function failure(c: any, err: unknown) {
  if (err instanceof OwnershipError) return c.json({ code: err.status, message: err.message }, err.status)
  if (err instanceof ProjectAccessError) return c.json({ code: err.status, message: err.message }, err.status)
  if (err instanceof EditError) return c.json({ code: err.status, message: err.message }, err.status)
  if (err instanceof OverseasError) return c.json({ code: err.status, message: err.message, error_code: err.code, details: err.details }, err.status)
  return serverError(c, '剪辑操作失败，请稍后重试')
}

app.get('/:id/edit', async c => {
  try {
    const { ep, drama } = await getEpisodeProjectForActor(projectActor(c), episodeId(c.req.param('id')), 'view')
    return success(c, await readEditProject(ep, drama, c.get('user').id))
  } catch (err) { return failure(c, err) }
})

app.put('/:id/edit', async c => {
  try {
    const { ep, drama } = await getEpisodeProjectForActor(projectActor(c), episodeId(c.req.param('id')), 'edit')
    let body: unknown
    try { body = await c.req.json() } catch { throw new EditError(400, '请求体必须是合法 JSON') }
    return success(c, await saveEditProject(ep, drama, c.get('user').id, body))
  } catch (err) { return failure(c, err) }
})

app.post('/:id/edit/render', async c => {
  try {
    const { ep, drama } = await getEpisodeProjectForActor(projectActor(c), episodeId(c.req.param('id')), 'edit')
    const mergeId = await startEditRender(ep, drama, c.get('user').id)
    return success(c, { merge_id: mergeId, status: 'processing' })
  } catch (err) { return failure(c, err) }
})

app.get('/:id/edit/jianying', async c => {
  let tempDir = ''
  try {
    const user = c.get('user')
    const { ep, drama } = await getEpisodeProjectForActor(projectActor(c), episodeId(c.req.param('id')), 'view')
    const rawVersion = c.req.query('version') || '5'
    if (rawVersion !== '5' && rawVersion !== '6') throw new EditError(400, '剪映版本只支持 5 或 6')
    const version = Number(rawVersion) as JianyingVersion
    const draftRoot = assertLocalDraftRoot(c.req.query('draft_root') || '')
    const project = await resolveEditProject(ep, drama, user.id, true)
    const draftName = safeDraftName(c.req.query('draft_name') || '', project.config.name)
    const draft = buildJianyingDraft(project, { version, draftRoot, draftName })
    logTaskStart('JianyingExport', 'episode-edit', {
      episodeId: ep.id, dramaId: ep.dramaId, userId: user.id, version, assets: draft.assets.length,
    })
    const zip = await createJianyingZip(draft)
    tempDir = zip.tempDir
    const stream = fs.createReadStream(zip.zipPath)
    let cleaned = false
    const cleanup = () => {
      if (cleaned) return
      cleaned = true
      cleanupJianyingZip(tempDir)
    }
    stream.on('close', () => {
      cleanup()
      logTaskSuccess('JianyingExport', 'episode-edit', { episodeId: ep.id, version, assets: draft.assets.length, bytes: zip.size })
    })
    stream.on('error', err => {
      cleanup()
      logTaskError('JianyingExport', 'episode-edit', { episodeId: ep.id, version, error: (err as Error).message })
    })
    c.req.raw.signal.addEventListener('abort', () => stream.destroy(), { once: true })
    const asciiName = zip.zipName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
    const encodedName = encodeURIComponent(zip.zipName).replace(/'/g, '%27')
    c.header('Content-Type', 'application/zip')
    c.header('Content-Length', String(zip.size))
    c.header('Content-Disposition', `attachment; filename="${asciiName}"; filename*=UTF-8''${encodedName}`)
    c.header('Cache-Control', 'no-store')
    c.header('X-Content-Type-Options', 'nosniff')
    return c.body(stream as any)
  } catch (err) {
    if (tempDir) cleanupJianyingZip(tempDir)
    return failure(c, err)
  }
})

export default app
