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

/** U5 稳定错误码：路由统一转 HTTP，前端按 code 映射双语文案。 */
export const OVERSEAS_ERROR_CODES = [
  'SOURCE_SUBTITLES_NOT_READY',
  'SAME_LANGUAGE',
  'INVALID_LANGUAGE',
  'TASK_ALREADY_RUNNING',
  'TASK_NOT_FOUND',
  'TRANSLATION_STALE',
  'TRANSLATION_INCOMPLETE',
  'AUDIO_STALE',
  'AUDIO_DURATION_MISMATCH',
  'INVALID_REMAKE_CONFIG',
  'FRAME_EXTRACTION_FAILED',
  'COST_CONFIRMATION_REQUIRED',
  'ESTIMATE_CHANGED',
  'EXPECTED_VIDEO_CHANGED',
  'VOICE_NOT_FOUND',
] as const

export type OverseasErrorCode = typeof OVERSEAS_ERROR_CODES[number]

const DEFAULT_MESSAGES: Record<OverseasErrorCode, string> = {
  SOURCE_SUBTITLES_NOT_READY: '请先完成本集自动配音，再翻译字幕',
  SAME_LANGUAGE: '源语言与目标语言不能相同',
  INVALID_LANGUAGE: '不支持的语言代码',
  TASK_ALREADY_RUNNING: '当前已有同类任务执行中',
  TASK_NOT_FOUND: '任务不存在',
  TRANSLATION_STALE: '译文已过期，请重新翻译',
  TRANSLATION_INCOMPLETE: '存在缺失或未完成的译文',
  AUDIO_STALE: '目标语音已过期、缺失或与译文不一致',
  AUDIO_DURATION_MISMATCH: '目标语音时长超出字幕时间轴',
  INVALID_REMAKE_CONFIG: '重制配置不合法',
  FRAME_EXTRACTION_FAILED: '原画面抽帧失败',
  COST_CONFIRMATION_REQUIRED: '请确认费用预估后再生成',
  ESTIMATE_CHANGED: '费用预估已变化，请重新确认',
  EXPECTED_VIDEO_CHANGED: '分镜视频已变化，请刷新后重试',
  VOICE_NOT_FOUND: '音色不存在或无权限',
}

export class OverseasError extends Error {
  readonly code: OverseasErrorCode
  readonly status: number
  readonly details?: unknown

  constructor(code: OverseasErrorCode, message?: string, status = 409, details?: unknown) {
    super(message || DEFAULT_MESSAGES[code])
    this.name = 'OverseasError'
    this.code = code
    this.status = status
    this.details = details
  }
}

export function isOverseasError(err: unknown): err is OverseasError {
  return err instanceof OverseasError
}
