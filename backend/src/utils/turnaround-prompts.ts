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
 * U2 角色三视图（turnaround）提示词模板：正面/侧面/背面/脸部特写四帧。
 * 帧型枚举与 sys_task.params.frameType 对齐；吸收开源实现的「同角色多帧保一致性」思路，
 * 模板全部自写（borrowing-sources B-004），每帧固定「同一角色、白色影棚背景」锚点。
 */

export const TURNAROUND_FRAMES = ['front', 'side', 'back', 'closeup'] as const
export type TurnaroundFrame = (typeof TURNAROUND_FRAMES)[number]

export function isTurnaroundFrame(v: unknown): v is TurnaroundFrame {
  return typeof v === 'string' && (TURNAROUND_FRAMES as readonly string[]).includes(v)
}

const FRAME_DIRECTION: Record<TurnaroundFrame, string> = {
  front: 'character turnaround sheet, FRONT view: standing upright facing the camera, arms relaxed at sides, full body visible head to toe',
  side: 'character turnaround sheet, SIDE profile view: standing upright facing screen-left, arms relaxed, full body visible head to toe',
  back: 'character turnaround sheet, BACK view: seen from behind, standing upright, showing rear costume details and hairstyle from the back',
  closeup: 'character reference close-up, HEAD AND SHOULDERS view: facing the camera, neutral expression, focus on facial features, hair and headwear details',
}

const CONSISTENCY_ANCHOR = [
  'exact same character as reference image, identical face, hairstyle, outfit and proportions',
  'neutral pose, no action',
  'clean pure white studio background, soft even lighting',
  'no text, no watermark, no logo',
].join(', ')

/** 组装单帧提示词：baseDesc 为角色基础描述（外观/造型），帧型指令前置 */
export function turnaroundPrompt(baseDesc: string, frame: TurnaroundFrame, stylePrompt = ''): string {
  return [
    FRAME_DIRECTION[frame],
    baseDesc || '',
    stylePrompt || '',
    CONSISTENCY_ANCHOR,
  ].filter(Boolean).join('. ')
}
