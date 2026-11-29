/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

/**
 * 成本预估端点（U6）— 提交前双轨预估（目录刊例价 / 用户折后价），租户内计算。
 * 独立薄路由：routes/tasks.ts 已贴 300 行红线，预估不再挤存量路由。
 */
import { Hono } from 'hono'
import { estimateVideoBatch } from '../services/cost-estimate.js'
import { getActiveConfig, getConfigById } from '../services/ai.js'
import { pricingUserId, resolveWorkspaceAttribution } from '../services/workspace-attribution.js'

const app = new Hono()

// POST /estimate/video —— body: { model?, provider?, configId?, count, duration }
// model 缺省时按「指定配置 → 当前启用视频配置」链解析实际计费模型；仅读价不提交任务
app.post('/video', async (c) => {
  const user = c.get('user')
  const body = await c.req.json().catch(() => ({} as Record<string, any>))
  const count = Math.min(500, Math.max(1, Number(body.count) || 1))
  const duration = Math.min(600, Math.max(0, Number(body.duration) || 5))
  const attribution = await resolveWorkspaceAttribution({ userId: user.id, workspaceId: c.get('workspace')?.id })

  let model = typeof body.model === 'string' ? body.model.trim() : ''
  let provider = typeof body.provider === 'string' ? body.provider.trim() : ''
  if (!model) {
    const config = body.configId
      ? await getConfigById(Number(body.configId), user.id, attribution.workspaceId)
      : await getActiveConfig('video', user.id, attribution.workspaceId)
    if (!config) return c.json({ error: '未配置视频模型' }, 400)
    model = config.model
    provider = provider || config.provider
  }

  const estimate = await estimateVideoBatch({ provider, model, count, seconds: duration, userId: pricingUserId(attribution, user.id) })
  return c.json({ model, provider, count, duration, ...estimate })
})

export default app
