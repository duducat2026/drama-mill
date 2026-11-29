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
 * DashScope TTS 适配器（U3）：qwen-tts / CosyVoice 走 multimodal-generation 同步端点，
 * 响应 output.audio.url（或 data 内联 base64）。端点协议形态冒烟已证（2026-11-27），
 * 非 2xx 抛厂商原文（AccessDenied/额度类错误码供失败诊断链消费）。
 */
import { joinProviderUrl } from './url'
import { syncHeaders } from './dashscope-shared'
import { tokenPlanRoot } from './token-plan'
import type { AIConfig, TTSProviderAdapter, TTSSynthesizeInput, TTSSynthesizeResult } from './types'

/** qwen-tts 系列默认同步直出音频 URL；模型清单由配置勾选，未选时用该兜底档 */
export const DASHSCOPE_TTS_DEFAULT_MODEL = 'qwen-tts'

export class DashScopeTTSAdapter implements TTSProviderAdapter {
  provider = 'dashscope'

  protected generateUrl(config: AIConfig): string {
    return joinProviderUrl(config.baseUrl, '/api/v1', '/services/aigc/multimodal-generation/generation')
  }

  buildRequest(config: AIConfig, input: TTSSynthesizeInput): { url: string; method: string; headers: Record<string, string>; body: any } {
    const text = (input.text || '').trim()
    if (!text) throw new Error('TTS 合成要求非空文本')
    if (!input.voice?.trim()) throw new Error('TTS 合成要求指定音色')
    const body: any = {
      model: input.model || config.model || DASHSCOPE_TTS_DEFAULT_MODEL,
      input: { text, voice: input.voice },
    }
    const parameters: Record<string, unknown> = {}
    if (input.format) parameters.format = input.format
    if (input.sampleRate) parameters.sample_rate = input.sampleRate
    if (Object.keys(parameters).length) body.parameters = parameters
    return { url: this.generateUrl(config), method: 'POST', headers: syncHeaders(config.apiKey), body }
  }

  async synthesize(config: AIConfig, input: TTSSynthesizeInput): Promise<TTSSynthesizeResult> {
    const req = this.buildRequest(config, input)
    const res = await fetch(req.url, { method: req.method, headers: req.headers, body: JSON.stringify(req.body) })
    const raw = await res.text()
    if (!res.ok) throw new Error(`DashScope TTS ${res.status}: ${raw.slice(0, 400)}`)
    let json: any
    try {
      json = JSON.parse(raw)
    } catch {
      throw new Error(`DashScope TTS 响应非 JSON: ${raw.slice(0, 200)}`)
    }
    if (json?.code && !json?.output) throw new Error(`DashScope TTS 业务错误 ${json.code}: ${String(json.message || '').slice(0, 300)}`)
    const audio = json?.output?.audio
    const url = typeof audio?.url === 'string' && audio.url ? audio.url : null
    const b64 = typeof audio?.data === 'string' && audio.data ? audio.data : null
    if (url) return { audioUrl: url }
    if (b64) return { audioBuffer: Buffer.from(b64, 'base64') }
    throw new Error(`DashScope TTS 响应缺少音频载荷: ${raw.slice(0, 200)}`)
  }
}

/** token-plan 套餐站点（U3 冒烟已证端点可达，权限随套餐）：同 DashScope 原生体，仅站点根归一 */
export class TokenPlanTTSAdapter extends DashScopeTTSAdapter {
  override provider = 'token-plan'

  protected override generateUrl(config: AIConfig): string {
    return joinProviderUrl(tokenPlanRoot(config.baseUrl), '/api/v1', '/services/aigc/multimodal-generation/generation')
  }
}
