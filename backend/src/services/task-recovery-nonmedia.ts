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

/** 非媒体任务隔离：translate/remake/tts 不得进入图片/视频恢复、看门狗或通用重试。 */
import { and, eq, inArray } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import type { TaskType } from './generation-shared.js'
import { finishNonMediaTask } from './nonmedia-task.js'

export const NON_MEDIA_TASK_TYPES = ['translate', 'remake', 'tts'] as const
export type NonMediaTaskType = typeof NON_MEDIA_TASK_TYPES[number]

export function isMediaTaskType(type: unknown): type is TaskType {
  return type === 'image' || type === 'video'
}

export function isNonMediaTaskType(type: unknown): type is NonMediaTaskType {
  return typeof type === 'string' && (NON_MEDIA_TASK_TYPES as readonly string[]).includes(type)
}

export function assertMediaTaskType(type: unknown): asserts type is TaskType {
  if (!isMediaTaskType(type)) throw new Error('非媒体任务只能通过出海/配音专用入口重试')
}

/** 启动时显式终结中断的非媒体任务，不自动重跑任何付费调用。 */
export async function failInterruptedNonMediaTasks(): Promise<number> {
  const rows = await db.select({ id: schema.sysTask.id }).from(schema.sysTask).where(and(
    eq(schema.sysTask.status, 'processing'),
    inArray(schema.sysTask.type, [...NON_MEDIA_TASK_TYPES]),
  ))
  let failed = 0
  for (const row of rows) {
    if (await finishNonMediaTask(row.id, 'failed',
      'TASK_INTERRUPTED：服务重启，非媒体任务已中断，请通过专用入口重试')) failed++
  }
  return failed
}
