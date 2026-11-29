/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** 当前工作室的存储配额与月度预算用量，owner/admin/member 均可查看。 */
import { Hono } from 'hono'
import { success } from '../utils/response.js'
import { workspacesEnabled } from '../utils/workspace-scope.js'
import { getWorkspaceQuotaStatus } from '../services/workspace-quota.js'
import { getWorkspaceCostStatus } from '../services/workspace-costs.js'

const app = new Hono()

app.get('/', async (c) => {
  if (!workspacesEnabled()) {
    return c.json({ code: 403, message: '工作室功能尚未启用' }, 403)
  }
  const workspaceId = c.get('workspace').id
  const [storage, monthlyCost] = await Promise.all([
    getWorkspaceQuotaStatus(workspaceId),
    getWorkspaceCostStatus(workspaceId),
  ])
  return success(c, { storage, monthly_cost: monthlyCost })
})

export default app
