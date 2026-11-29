/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 翻译、目标 SRT、目标语音与任务进度路由。 */
import { Hono } from 'hono'
import { success } from '../utils/response.js'
import { getNonMediaTask, listEpisodeTranslations, requireLanguage, saveManualTranslation } from '../services/translate-crud.js'
import { startEpisodeTranslation } from '../services/translate-runner.js'
import { exportTranslationSrt } from '../services/translate-srt.js'
import { startTranslationDub } from '../services/translate-voice.js'
import { getEpisodeScope, overseasFailure, toId } from './overseas-shared.js'

const app = new Hono()
const body = async (c: any) => { try { return await c.req.json() } catch { return {} } }

app.get('/:id/overseas/translations', async (c) => {
  try {
    const scope = await getEpisodeScope(c)
    const targetLang = requireLanguage(c.req.query('target_lang'))
    return success(c, await listEpisodeTranslations(scope, targetLang))
  } catch (err) { return overseasFailure(c, err) }
})

app.post('/:id/overseas/translations', async (c) => {
  try {
    const scope = await getEpisodeScope(c)
    return success(c, await startEpisodeTranslation(scope, await body(c)))
  } catch (err) { return overseasFailure(c, err) }
})

app.post('/:id/overseas/translations/retry', async (c) => {
  try {
    const scope = await getEpisodeScope(c)
    const input = await body(c)
    return success(c, await startEpisodeTranslation(scope, { ...input, overwrite: true }))
  } catch (err) { return overseasFailure(c, err) }
})

app.put('/:id/overseas/translations/:translationId', async (c) => {
  try {
    const scope = await getEpisodeScope(c)
    const translationId = toId(c.req.param('translationId'))
    if (!translationId) return overseasFailure(c, new Error('翻译行 ID 无效'))
    return success(c, await saveManualTranslation(scope, translationId, await body(c)))
  } catch (err) { return overseasFailure(c, err) }
})

app.get('/:id/overseas/translations/:targetLang/srt', async (c) => {
  try {
    const scope = await getEpisodeScope(c)
    const targetLang = requireLanguage(c.req.param('targetLang'))
    return success(c, await exportTranslationSrt(scope, targetLang))
  } catch (err) { return overseasFailure(c, err) }
})

app.post('/:id/overseas/translations/:targetLang/dub', async (c) => {
  try {
    const scope = await getEpisodeScope(c)
    const targetLang = requireLanguage(c.req.param('targetLang'))
    return success(c, await startTranslationDub(scope, { ...(await body(c)), target_lang: targetLang }))
  } catch (err) { return overseasFailure(c, err) }
})

app.get('/:id/overseas/translations/tasks/:taskId', async (c) => {
  try {
    const scope = await getEpisodeScope(c)
    const taskId = toId(c.req.param('taskId'))
    if (!taskId) return overseasFailure(c, new Error('任务 ID 无效'))
    return success(c, await getNonMediaTask(scope, taskId))
  } catch (err) { return overseasFailure(c, err) }
})

export default app
