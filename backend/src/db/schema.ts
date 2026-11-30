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
 * Drizzle schema 门面：db/index.ts 通过 `import * as schema` 汇总。
 * 具体表定义按内容/平台两组拆到 schema-content.ts 与 schema-config.ts。
 */
export * from './schema-content.js'
export * from './schema-config.js'
export * from './schema-tasks.js'
export * from './schema-open-api.js'
export * from './schema-catalog.js'
export * from './schema-subjects.js'
export * from './schema-audio.js'
export * from './schema-overseas.js'
export * from './schema-workspaces.js'
export * from './schema-canvas.js'
