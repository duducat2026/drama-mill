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
 * OpenAI TTS 适配器（U3）：POST {base}/v1/audio/speech，响应直接是音频字节流。
 * 模型 gpt-4o-mini-tts / tts-1 由配置勾选；voice 用厂商 ID（alloy/echo/…）。
 */
import { joinProviderUrl } from './url'
import type { AIConfig, TTSProviderAdapter, TTSSynthesizeInput, TTSSynthesizeResult } from './types'

export const OPENAI_TTS_DEFAULT_MODEL = 'tts-1'

export class OpenAITTSAdapter implements TTSProviderAdapter {
  provider = 'openai'

  buildRequest(config: AIConfig, input: TTSSynthesizeInput) {
    const text = (input.text || '').trim()
    if (!text) throw new Error('TTS 合成要求非空文本')
    if (!input.voice?.trim()) throw new Error('TTS 合成要求指定音色')
    return {
      url: joinProviderUrl(config.baseUrl, '/v1', '/audio/speech'),
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
      body: {
        model: input.model || config.model || OPENAI_TTS_DEFAULT_MODEL,
        voice: input.voice,
        input: text,
        response_format: input.format === 'wav' ? 'wav' : 'mp3',
        ...(input.sampleRate ? { sample_rate: input.sampleRate } : {}),
      },
    }
  }

  async synthesize(config: AIConfig, input: TTSSynthesizeInput): Promise<TTSSynthesizeResult> {
    const req = this.buildRequest(config, input)
    const res = await fetch(req.url, { method: req.method, headers: req.headers, body: JSON.stringify(req.body) })
    if (!res.ok) {
      const raw = await res.text().catch(() => '')
      throw new Error(`OpenAI TTS ${res.status}: ${raw.slice(0, 400)}`)
    }
    const buf = Buffer.from(await res.arrayBuffer())
    if (!buf.length) throw new Error('OpenAI TTS 响应为空字节流')
    return { audioBuffer: buf }
  }
}
