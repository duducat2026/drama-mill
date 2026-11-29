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

/** U3/U5 共用 TTS 单行合成：音色解析、厂商调用、下载、租户落盘与 ffprobe。 */
import fs from 'fs'
import path from 'path'
import { and, eq, isNull } from 'drizzle-orm'
import { v4 as uuid } from 'uuid'
import { db, schema } from '../db/index.js'
import { buildAssetDir, staticRelPath } from '../utils/storage.js'
import { runFfprobe } from '../utils/ffmpeg.js'
import { GEN_MAX_CONCURRENT_TTS } from '../utils/rate-config.js'
import { getTTSAdapter } from './adapters/registry.js'
import type { AIConfig } from './adapters/types.js'
import type { DialogueLine } from '../utils/dialogue-parser.js'
import { registerMediaFile, type MediaRegistrationOptions } from './media-registry.js'

export interface DubLineResult {
  seq: number
  speaker: string
  chars: number
  audioPath: string | null
  durationMs: number | null
  status: 'completed' | 'failed'
  error?: string
}

class Semaphore {
  private free: number
  private waiters: (() => void)[] = []
  constructor(max: number) { this.free = max }
  async acquire(): Promise<void> {
    if (this.free > 0) { this.free--; return }
    await new Promise<void>((resolve) => this.waiters.push(resolve))
  }
  release(): void {
    const next = this.waiters.shift()
    if (next) next()
    else this.free++
  }
}

const ttsSemaphore = new Semaphore(GEN_MAX_CONCURRENT_TTS)

async function downloadAudio(url: string): Promise<Buffer> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`配音音频下载失败 HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  if (!buf.length) throw new Error('配音音频下载为空')
  return buf
}

export async function probeAudioMs(absPath: string): Promise<number | null> {
  try {
    const out = await runFfprobe(['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', absPath])
    const sec = Number(out.trim())
    return Number.isFinite(sec) && sec > 0 ? Math.round(sec * 1000) : null
  } catch {
    return null
  }
}

/** 音色 key → voices 行（官方预设或当前工作室可见音色）；查不到抛错。 */
export async function loadVoiceRow(key: string, userId: number, workspaceId?: number | null, workspaceType?: 'personal' | 'team' | null) {
  const rows = await db.select().from(schema.voices)
    .where(and(eq(schema.voices.key, key), isNull(schema.voices.deletedAt)))
  const hit = rows.find((v) => v.userId === null
    || (workspaceId != null
      ? workspaceType === 'personal'
        ? v.userId === userId && (v.workspaceId == null || v.workspaceId === workspaceId)
        : v.workspaceId === workspaceId
      : v.userId === userId))
  if (!hit) throw new Error(`音色未登记: ${key}（请到音色库绑定）`)
  return hit
}

/** 单行合成 + 落盘 + 实测时长；调用方决定如何记录逐行失败。 */
export async function synthesizeLine(
  line: DialogueLine,
  seq: number,
  config: AIConfig,
  voiceKey: string,
  dramaId: number,
  userId: number,
  episodeId?: number,
  options: MediaRegistrationOptions = {},
  workspaceId?: number | null,
  workspaceType?: 'personal' | 'team' | null,
): Promise<{ result: DubLineResult; voiceRef: string; model: string }> {
  const voice = await loadVoiceRow(voiceKey, userId, workspaceId, workspaceType)
  const adapter = getTTSAdapter(voice.provider || config.provider)
  await ttsSemaphore.acquire()
  try {
    const out = await adapter.synthesize(config, { text: line.text, voice: voice.voiceRef || voiceKey, format: 'mp3' })
    const buf = out.audioBuffer?.length ? out.audioBuffer : (out.audioUrl ? await downloadAudio(out.audioUrl) : null)
    if (!buf?.length) throw new Error('厂商未返回音频载荷')
    const dir = buildAssetDir('audio', userId, dramaId)
    fs.mkdirSync(dir, { recursive: true })
    const filename = `${uuid()}.mp3`
    const abs = path.join(dir, filename)
    fs.writeFileSync(abs, buf)
    const durationMs = await probeAudioMs(abs)
    const audioPath = staticRelPath('audio', `${userId}/${dramaId}`, filename)
    await registerMediaFile(audioPath, { userId, workspaceId, dramaId, episodeId }, options)
    return {
      voiceRef: voice.voiceRef || voiceKey,
      model: config.model,
      result: {
        seq,
        speaker: line.speaker,
        chars: [...line.text].length,
        audioPath,
        durationMs,
        status: 'completed',
      },
    }
  } finally {
    ttsSemaphore.release()
  }
}
