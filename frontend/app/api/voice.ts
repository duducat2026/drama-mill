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

// U3 音色库 API（voiceAPI 经门面 ~/composables/useApi 汇总导出）
import { api, BASE, authHeaders } from './core'

/** voices 行：key 是 characters.voice_id / dramas.narrator_voice_id 实际存储的引用 */
export interface VoiceItem {
  id: number
  key: string
  name: string
  kind: 'preset' | 'ai' | 'upload'
  provider: string | null
  voiceRef: string | null
  description: string | null
  samplePath: string | null
  origin: 'official' | 'created'
  durationMs?: number | null
}

export interface VoiceGroups {
  preset: VoiceItem[]
  mine: VoiceItem[]
}

export const voiceAPI = {
  list: () => api.get<VoiceGroups>('/voices'),

  /** 上传样音建音色：multipart 直传，后端抽音轨校验 3~12 秒 */
  upload: async (file: File, name?: string): Promise<VoiceItem> => {
    const fd = new FormData()
    fd.append('file', file)
    if (name) fd.append('name', name)
    const resp = await fetch(`${BASE}/voices/upload`, { method: 'POST', body: fd, headers: authHeaders() })
    const json = await resp.json().catch(() => ({}))
    if (!resp.ok || json.code >= 400) throw new Error(json.message || `${resp.status}`)
    return json.data
  },

  /** AI 生成音色：{name?, character_id?|brief?}，LLM 产音色描述 + 厂商合成样音 */
  generateAi: (input: { name?: string; character_id?: number; brief?: string }) =>
    api.post<VoiceItem>('/voices/ai', input),

  /** 角色绑定音色（voice_key 传 null 解绑） */
  bind: (characterId: number, voiceKey: string | null) =>
    api.post('/voices/bind', { character_id: characterId, voice_key: voiceKey }),

  /** 项目旁白音色 */
  setNarrator: (dramaId: number, voiceKey: string) =>
    api.post('/voices/narrator', { drama_id: dramaId, voice_key: voiceKey }),

  remove: (id: number) => api.del(`/voices/${id}`),
}
