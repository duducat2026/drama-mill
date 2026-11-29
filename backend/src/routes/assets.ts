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
 * U2 三层主体资产库路由薄壳：挂载主体/造型/版本三个子路由（命名避开 admin 下媒体资产同名）。
 */
import { Hono } from 'hono'
import subjectRoutes from './assets-subject.js'
import styleRoutes from './assets-styles.js'
import versionRoutes from './assets-versions.js'

const app = new Hono()

app.route('/', styleRoutes)
app.route('/', versionRoutes)
app.route('/', subjectRoutes)

export default app
