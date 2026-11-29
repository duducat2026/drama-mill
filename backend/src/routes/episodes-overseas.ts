/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 出海套件路由壳：总览、翻译与简化重制。 */
import { Hono } from 'hono'
import { success } from '../utils/response.js'
import { getOverseasOverview } from '../services/overseas-overview.js'
import episodesOverseasTranslate from './episodes-overseas-translate.js'
import episodesOverseasRemake from './episodes-overseas-remake.js'
import { getEpisodeScope, overseasFailure } from './overseas-shared.js'

const app = new Hono()
app.route('/', episodesOverseasTranslate)
app.route('/', episodesOverseasRemake)

app.get('/:id/overseas/overview', async (c) => {
  try {
    const scope = await getEpisodeScope(c)
    return success(c, await getOverseasOverview(scope))
  } catch (err) { return overseasFailure(c, err) }
})

export default app
