/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** AI 配置连通性探测与已保存配置的最小生成测试。 */
import { Hono } from 'hono'
import { schema } from '../db/index.js'
import { isOfficialProvider } from '../services/ai.js'
import { runTextGenerationTest, runTtsGenerationTest, submitMediaGenerationTest } from '../services/ai-test.js'
import { describeFailure } from '../services/failure-detail.js'
import { aiConfigBrief } from '../services/ai-config-redaction.js'
import { canManageAiConfig } from '../services/ai-config-scope.js'
import { badRequest, notFound, success } from '../utils/response.js'
import { logTaskError, logTaskProgress, logTaskSuccess, redactUrl } from '../utils/task-logger.js'
import {
  buildProbe, parseModelList, probeMessage, REACHABLE_STATUS, PARAM_REJECTED, unsafeBaseUrl,
} from './ai-config-probe.js'
import { configForbidden, loadAiConfigAccess } from './ai-config-access.js'

const app = new Hono()

// POST /ai-configs/test — 连通性探测：不发真实生成参数，只看端点/鉴权
app.post('/test', async (c) => {
  const body = await c.req.json()
  const configId = Number(body.config_id)
  let saved: typeof schema.aiServiceConfigs.$inferSelect | undefined
  if (configId) {
    const access = await loadAiConfigAccess(c, configId)
    if (!access) return notFound(c)
    if (!canManageAiConfig(access.scope)) return configForbidden(c)
    saved = access.row
  }
  if (!body.service_type || !body.provider || !body.base_url) {
    return badRequest(c, 'service_type, provider and base_url are required')
  }
  if (!isOfficialProvider(body.service_type, body.provider)) {
    return badRequest(c, 'Unsupported service_type/provider')
  }
  const baseUrlError = await unsafeBaseUrl(body.base_url)
  if (baseUrlError) return badRequest(c, baseUrlError)

  const requestedModel = Array.isArray(body.model) ? body.model[0] : body.model
  const model = requestedModel || (saved ? parseModelList(saved.model)[0] : undefined)
  const apiKey = typeof body.api_key === 'string' && body.api_key.trim() ? body.api_key.trim() : saved?.apiKey
  const probe = buildProbe(body.service_type, body.provider, body.base_url, model, apiKey)
  const probeUrl = redactUrl(probe.url)
  logTaskProgress('AIConfig', 'probe-start', {
    url: probeUrl, method: probe.method, provider: body.provider, serviceType: body.service_type,
  })
  try {
    const resp = await fetch(probe.url, {
      method: probe.method,
      headers: probe.headers,
      body: probe.body ? JSON.stringify(probe.body) : undefined,
    })
    const text = await resp.text()
    const reachable = REACHABLE_STATUS.includes(resp.status)
    const paramValidationError = resp.status === 400 && PARAM_REJECTED.test(text)
    const ok = resp.ok || paramValidationError
    const payload = {
      ok, reachable, status: resp.status, status_text: resp.statusText,
      method: probe.method, url: probeUrl, message: probeMessage(reachable, ok, resp.ok),
    }
    if (reachable) logTaskSuccess('AIConfig', 'probe-done', { url: probeUrl, status: resp.status, provider: body.provider })
    else logTaskError('AIConfig', 'probe-unexpected', { url: probeUrl, status: resp.status, provider: body.provider })
    return success(c, payload)
  } catch (error: any) {
    logTaskError('AIConfig', 'probe-failed', { error: error.message, url: probeUrl, provider: body.provider })
    return success(c, {
      ok: false, reachable: false, method: probe.method, url: probeUrl, message: error.message || '请求失败',
    })
  }
})

// POST /ai-configs/:id/generate-test — 真发一枪：文本同步回文，图片/视频回 task_id 供轮询
app.post('/:id/generate-test', async (c) => {
  const id = Number(c.req.param('id'))
  const access = await loadAiConfigAccess(c, id)
  if (!access) return notFound(c)
  if (!canManageAiConfig(access.scope)) return configForbidden(c)
  const { row } = access
  const workspaceId = access.scope.workspaceId
  const started = Date.now()
  try {
    if (row.serviceType === 'text') return success(c, { ok: true, ...await runTextGenerationTest(id, access.scope.userId!, workspaceId) })
    if (row.serviceType === 'tts') return success(c, { ok: true, ...await runTtsGenerationTest(id, access.scope.userId!, workspaceId) })
    if (row.serviceType === 'image' || row.serviceType === 'video') {
      return success(c, { ok: true, ...await submitMediaGenerationTest(row.serviceType, id, access.scope.userId!, workspaceId) })
    }
    return badRequest(c, '该服务类型不支持生成测试')
  } catch (error: any) {
    const detail = describeFailure(error, { serviceType: row.serviceType, provider: row.provider })
    logTaskError('AIConfig', 'generate-test-failed', {
      error: detail.raw.slice(0, 300), requestId: detail.request_id,
      upstreamStatus: detail.upstream_status, kind: detail.kind,
      provider: row.provider, serviceType: row.serviceType, configId: id,
    })
    return success(c, {
      ok: false,
      service_type: row.serviceType,
      config_id: id,
      provider: row.provider || '',
      model: parseModelList(row.model)[0] || '',
      elapsed_ms: Date.now() - started,
      config: aiConfigBrief(row),
      task_id: null,
      error: detail,
    })
  }
})

export default app
