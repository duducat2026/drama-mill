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
 * U3 音色库路由（挂 /api/v1/voices；鉴权由 api 全局 authMiddleware 承担）：
 * 三来源统一入口——列表 / 上传样音 / AI 生成 / 角色绑定 / 旁白音色 / 删除。
 */
import { Hono } from 'hono'
import { badRequest, success } from '../utils/response.js'
import {
  bindCharacterVoice, deleteVoice, generateAiVoice, importUploadVoice, listVoices,
} from '../services/voice-service.js'
import { setNarratorVoice } from '../services/subtitle-service.js'

const app = new Hono()

const AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac'])
const toId = (v: string | undefined) => parseInt(v || '', 10) || 0

app.get('/', async (c) => success(c, await listVoices(c.get('user'))))

// 上传样音：multipart(file, name?)
app.post('/upload', async (c) => {
  const body = await c.req.formData().catch(() => null)
  const file = body?.get('file')
  if (!(file instanceof File)) return badRequest(c, '请上传音频文件（multipart/form-data 的 file 字段）')
  // 扩展名直接从文件名尾部取：URL 黑客式解析会把域名里的点误当扩展分隔
  const rawName = String(file.name || 'audio.mp3')
  const ext = (rawName.includes('.') ? rawName.slice(rawName.lastIndexOf('.')) : '.mp3').toLowerCase()
  if (!AUDIO_EXTS.has(ext)) return badRequest(c, `不支持的音频格式 ${ext}（可用：${[...AUDIO_EXTS].join(' ')}）`)
  const buffer = Buffer.from(await file.arrayBuffer())
  const name = typeof body?.get('name') === 'string' ? body.get('name') as string : undefined
  try {
    return success(c, await importUploadVoice(c.get('user'), { name, buffer, srcExt: ext }))
  } catch (err) {
    return badRequest(c, (err as Error).message)
  }
})

// AI 生成音色：{name?, character_id?|brief?}
app.post('/ai', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  try {
    return success(c, await generateAiVoice(c.get('user'), {
      name: typeof body.name === 'string' ? body.name : undefined,
      character_id: Number(body.character_id) || undefined,
      brief: typeof body.brief === 'string' ? body.brief : undefined,
    }))
  } catch (err) {
    return badRequest(c, (err as Error).message)
  }
})

// 角色绑定音色：{character_id, voice_key|null}
app.post('/bind', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const id = Number(body.character_id) || 0
  if (!id) return badRequest(c, 'character_id 必填')
  try {
    return success(c, await bindCharacterVoice(c.get('user'), id, body.voice_key === null || body.voice_key === '' ? null : String(body.voice_key || '')))
  } catch (err) {
    return badRequest(c, (err as Error).message)
  }
})

// 项目旁白音色：{drama_id, voice_key}
app.post('/narrator', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const dramaId = Number(body.drama_id) || 0
  if (!dramaId) return badRequest(c, 'drama_id 必填')
  try {
    return success(c, await setNarratorVoice(c.get('user'), dramaId, String(body.voice_key || '')))
  } catch (err) {
    return badRequest(c, (err as Error).message)
  }
})

app.delete('/:id', async (c) => {
  const id = toId(c.req.param('id'))
  if (!id) return badRequest(c, '音色 ID 无效')
  try {
    return success(c, await deleteVoice(c.get('user'), id))
  } catch (err) {
    return badRequest(c, (err as Error).message)
  }
})

export default app
