/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 简化重制路由：配置、抽帧、费用预估、父子任务与应用/恢复。 */
import { Hono } from 'hono'
import { success } from '../utils/response.js'
import { saveRemakeConfig } from '../services/remake-config.js'
import { extractRemakeFrame } from '../services/remake-frame.js'
import { prepareRemakeGeneration, startEpisodeRemake } from '../services/remake-start.js'
import { listRemakeTasks } from '../services/remake-tasks.js'
import { applyRemakeVideo } from '../services/remake-apply.js'
import { getEpisodeScope, overseasFailure, toId } from './overseas-shared.js'

const app = new Hono()
const body = async (c: any) => { try { return await c.req.json() } catch { return {} } }

app.put('/:id/overseas/config', async (c) => {
  try {
    const scope = await getEpisodeScope(c)
    return success(c, await saveRemakeConfig(scope, await body(c)))
  } catch (err) { return overseasFailure(c, err) }
})

app.post('/:id/overseas/frames', async (c) => {
  try {
    const scope = await getEpisodeScope(c)
    return success(c, await extractRemakeFrame(scope, await body(c)))
  } catch (err) { return overseasFailure(c, err) }
})

app.post('/:id/overseas/remake/estimate', async (c) => {
  try {
    const scope = await getEpisodeScope(c)
    const prepared = await prepareRemakeGeneration(scope, await body(c))
    return success(c, {
      ...prepared.estimate, shot_ids: prepared.selected.map((row) => row.id),
      provider: prepared.aiConfig.provider, model: prepared.generation.model,
      duration: prepared.generation.duration,
    })
  } catch (err) { return overseasFailure(c, err) }
})

app.post('/:id/overseas/remake/generate', async (c) => {
  try {
    const scope = await getEpisodeScope(c)
    return success(c, await startEpisodeRemake(scope, await body(c)))
  } catch (err) { return overseasFailure(c, err) }
})

app.get('/:id/overseas/remake/tasks', async (c) => {
  try {
    const scope = await getEpisodeScope(c)
    return success(c, await listRemakeTasks(scope))
  } catch (err) { return overseasFailure(c, err) }
})

app.post('/:id/overseas/remake/tasks/:taskId/apply', async (c) => {
  try {
    const scope = await getEpisodeScope(c)
    const taskId = toId(c.req.param('taskId'))
    if (!taskId) return overseasFailure(c, new Error('任务 ID 无效'))
    return success(c, await applyRemakeVideo(scope, taskId, 'apply', await body(c)))
  } catch (err) { return overseasFailure(c, err) }
})

app.post('/:id/overseas/remake/tasks/:taskId/restore', async (c) => {
  try {
    const scope = await getEpisodeScope(c)
    const taskId = toId(c.req.param('taskId'))
    if (!taskId) return overseasFailure(c, new Error('任务 ID 无效'))
    return success(c, await applyRemakeVideo(scope, taskId, 'restore', await body(c)))
  } catch (err) { return overseasFailure(c, err) }
})

export default app
