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
 * 适配器路由表：AI 配置里的 provider 字符串 → 具体 Adapter 单例。
 * 图片与视频各一张表；查不到即抛错（宁可早失败，不静默走错厂商）。
 */
import { OpenAIImageAdapter } from './openai-image'
import { GeminiImageAdapter } from './gemini-image'
import { VolcEngineImageAdapter } from './volcengine-image'
import { VolcEngineVideoAdapter } from './volcengine-video'
import { MiniMaxVideoAdapter } from './minimax-video'
import { DashScopeImageAdapter, DashScopeVideoAdapter } from './dashscope'
import { TokenPlanImageAdapter, TokenPlanVideoAdapter } from './token-plan'
import { ModelRouterImageAdapter, ModelRouterVideoAdapter } from './model-router'
import { DashScopeTTSAdapter, TokenPlanTTSAdapter } from './dashscope-tts'
import { OpenAITTSAdapter } from './openai-tts'
import type { ImageProviderAdapter, TTSProviderAdapter, VideoProviderAdapter } from './types'

/** 生图侧注册表（openai/gemini/volcengine/dashscope + 自建网关）；百炼 Token Plan 个人版图片走同步多模态端点 */
export const imageAdapters: Record<string, ImageProviderAdapter> = {
  'model-router': new ModelRouterImageAdapter(),
  'token-plan': new TokenPlanImageAdapter(),
  dashscope: new DashScopeImageAdapter(),
  gemini: new GeminiImageAdapter(),
  openai: new OpenAIImageAdapter(),
  volcengine: new VolcEngineImageAdapter(),
}

/** 生视频侧注册表（无 openai/gemini 系厂商） */
export const videoAdapters: Record<string, VideoProviderAdapter> = {
  'model-router': new ModelRouterVideoAdapter(),
  'token-plan': new TokenPlanVideoAdapter(),
  dashscope: new DashScopeVideoAdapter(),
  minimax: new MiniMaxVideoAdapter(),
  volcengine: new VolcEngineVideoAdapter(),
}

/** U3 TTS 侧注册表（同步短任务；model-router 网关无 TTS 模型不入表） */
export const ttsAdapters: Record<string, TTSProviderAdapter> = {
  dashscope: new DashScopeTTSAdapter(),
  'token-plan': new TokenPlanTTSAdapter(),
  openai: new OpenAITTSAdapter(),
}

/** 图片侧取适配器；provider 小写归一后查表，未注册即拒 */
export function getImageAdapter(provider: string): ImageProviderAdapter {
  const hit = imageAdapters[provider.toLowerCase()]
  if (!hit) {
    throw new Error(`Unsupported image provider: ${provider}`)
  }
  return hit
}

/** 视频侧取适配器；同上策略 fail-closed */
export function getVideoAdapter(provider: string): VideoProviderAdapter {
  const hit = videoAdapters[provider.toLowerCase()]
  if (!hit) {
    throw new Error(`Unsupported video provider: ${provider}`)
  }
  return hit
}

/** TTS 侧取适配器（U3）；未注册厂商 fail-closed，与图片/视频同策略 */
export function getTTSAdapter(provider: string): TTSProviderAdapter {
  const hit = ttsAdapters[provider.toLowerCase()]
  if (!hit) {
    throw new Error(`Unsupported TTS provider: ${provider}`)
  }
  return hit
}
