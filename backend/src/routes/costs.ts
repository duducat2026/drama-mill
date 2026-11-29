/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * AI 成本路由 — 普通用户维度聚合（项目/剧集汇总 + 调用明细）
 * 管理员全量查询在 /admin/costs
 */
import { Hono } from 'hono'
import { success, badRequest } from '../utils/response.js'
import { aggregateCosts } from '../services/cost.js'
import { getEpisodeForActor, getProjectForActor, visibleDramaIds } from '../services/project-access.js'
import { isWorkspaceManager, projectActor, workspacesEnabled } from '../utils/workspace-scope.js'

const app = new Hono()

// GET /costs/my?drama_id=&episode_id=&limit= — 当前用户成本聚合
app.get('/my', async (c) => {
  const user = c.get('user')
  const dramaId = Number(c.req.query('drama_id')) || undefined
  const episodeId = Number(c.req.query('episode_id')) || undefined
  const limit = Math.min(500, Number(c.req.query('limit')) || 100)
  if (!workspacesEnabled()) {
    return success(c, await aggregateCosts({ userId: user.id, dramaId, episodeId, limit }))
  }

  const actor = projectActor(c)
  let resolvedDramaId = dramaId
  if (episodeId) {
    const episode = await getEpisodeForActor(actor, episodeId, 'view')
    if (resolvedDramaId && resolvedDramaId !== episode.dramaId) return badRequest(c, 'episode 不属于该项目')
    resolvedDramaId = episode.dramaId
  }
  if (resolvedDramaId) await getProjectForActor(actor, resolvedDramaId, 'view')
  const dramaIds = await visibleDramaIds(actor)
  const data = await aggregateCosts({
    workspaceId: actor.workspace!.id, dramaId: resolvedDramaId, episodeId, limit,
    dramaIds, includeUnattributed: isWorkspaceManager(actor.workspace!.role),
  })
  return success(c, data)
})

export default app
