/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/**
 * 视频模型时长能力单一来源：单个分镜头的生成时长与模型单次生成能力保持一致。
 * 分镜时长原样透传，仅在超出模型单次生成区间时收敛到边界；
 * 前端 useVideoDurationRange.ts 镜像本表（同值），修改必须双侧同步。
 */
import { isHappyHorseVideoModel, isHappyWanVideoModel, isWan3VideoModel } from './dashscope-shared'

export interface VideoDurationRange { min: number; max: number }

/** 模型族 → 单次生成时长区间（秒）；happywan 实测 2-45（-1 自动时长平台不采用） */
export function getVideoDurationRange(model?: string | null): VideoDurationRange {
  const name = (model || '').trim()
  if (isHappyWanVideoModel(name)) return { min: 2, max: 45 }
  if (isWan3VideoModel(name)) return { min: 2, max: 30 }
  if (isHappyHorseVideoModel(name)) return { min: 3, max: 15 }
  // wan2.7 / wan2.6 旧格式与未知模型兜底
  return { min: 2, max: 15 }
}

/** 取整 → 缺省 5 → 按模型区间钳制（模型名先剥 symbol/ 前缀，判定函数内部处理） */
export function normalizeVideoDuration(duration?: number | null, model?: string | null): number {
  const parsed = Math.round(Number(duration || 5))
  if (!Number.isFinite(parsed)) return 5
  const { min, max } = getVideoDurationRange(model)
  return Math.min(max, Math.max(min, parsed))
}