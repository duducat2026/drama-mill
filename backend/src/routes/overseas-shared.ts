/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 路由共用：集归属、参数与统一 error_code 响应。 */
import type { Context } from 'hono'
import { badRequest } from '../utils/response.js'
import { assertEpisodeForActor } from '../services/project-access.js'
import { projectActor, workspacesEnabled } from '../utils/workspace-scope.js'
import { OverseasError } from '../services/overseas-errors.js'
import type { TranslationScope } from '../services/translate-crud.js'
import type { AuthUser } from '../services/auth.js'

export const toId = (value: string | undefined) => Number.parseInt(value || '', 10) || 0

export async function getEpisodeScope(c: Context): Promise<TranslationScope> {
  const user = c.get('user') as AuthUser
  const actor = projectActor(c)
  const episodeId = toId(c.req.param('id'))
  if (!episodeId) throw new OverseasError('SOURCE_SUBTITLES_NOT_READY', '集 ID 无效', 400)
  const episode = await assertEpisodeForActor(actor, episodeId, undefined, 'edit')
  return {
    userId: user.id,
    workspaceId: workspacesEnabled() ? actor.workspace?.id : null,
    workspaceType: workspacesEnabled() ? actor.workspace?.type : null,
    dramaId: episode.dramaId,
    episodeId,
  }
}

export function overseasFailure(c: Context, err: unknown) {
  if (err instanceof OverseasError) {
    return c.json({ code: err.status, message: err.message, error_code: err.code, details: err.details }, err.status as any)
  }
  return badRequest(c, (err as Error).message || '请求失败')
}
