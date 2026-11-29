/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

import type { Context, Next } from 'hono'
import { and, eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'

/** 开放 API 审计只记录元数据，不记录 Key、提示词、回调地址或文件正文。 */
export async function openApiAudit(c: Context, next: Next) {
  try {
    await next()
  } finally {
    const principal = c.get('openPrincipal')
    if (principal) {
      try {
        let publicJobId = c.req.param('job_id') || null
        if (!publicJobId && c.req.method === 'POST' && /^\/open\/v1\/jobs\/(?:images|videos)$/.test(c.req.path)) {
          const payload = await c.res.clone().json() as { job_id?: string }
          publicJobId = payload.job_id || null
        }
        let openJobId: number | null = null
        if (publicJobId) {
          const [job] = await db.select({ id: schema.openJobs.id }).from(schema.openJobs).where(and(
            eq(schema.openJobs.jobId, publicJobId), eq(schema.openJobs.userId, principal.userId),
          )).limit(1)
          openJobId = job?.id || null
        }
        await db.insert(schema.auditLogs).values({
          userId: principal.userId,
          username: principal.username,
          role: 'api_key',
          method: c.req.method,
          path: c.req.path,
          action: `open_api.${c.req.method.toLowerCase()}`,
          detail: JSON.stringify({ request_id: principal.requestId, job_id: publicJobId, api_key_id: principal.apiKeyId }),
          apiKeyId: principal.apiKeyId,
          openJobId,
          workspaceId: principal.workspaceId,
          ip: c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('x-real-ip') || '',
          status: c.res.status,
          createdAt: now(),
        })
      } catch (err) {
        console.warn('[open-api-audit] 审计写入失败:', (err as Error).message)
      }
    }
  }
}
