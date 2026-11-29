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
 * U3 TTS 配音编排（同步短任务）：分镜 description → 台词行 → 逐行合成落盘
 * → ffprobe 实测时长 → subtitles 行 → sys_task(type='tts') 审计 + usage 入账。
 * 不入 image/video 队列槽位；并发由 GEN_MAX_CONCURRENT_TTS 信号量控制。
 * 重配语义：同镜再配音先清旧行（物理删，音频文件由重配覆盖写自然弃用）。
 */
import { and, eq, isNull } from 'drizzle-orm'
import { db, getInsertId, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { logTaskError, logTaskStart, logTaskSuccess } from '../utils/task-logger.js'
import { getActiveConfig } from './ai.js'
import { recordTtsUsage } from './cost.js'
import { parseDialogue, dialogueCharCount, type DialogueLine } from '../utils/dialogue-parser.js'
import { synthesizeLine, type DubLineResult } from './tts-line.js'
import { invalidateStoryboardTranslations } from './translate-source.js'
import type { AuthUser } from './auth.js'
import { resolveWorkspaceAttribution } from './workspace-attribution.js'
import { markMediaDeleted } from './media-registry.js'
import { finishNonMediaTask } from './nonmedia-task.js'
import { reserveTaskUsage } from './workspace-task-budget.js'

export type { DubLineResult } from './tts-line.js'

export interface StoryboardDubResult {
  storyboardId: number
  lines: DubLineResult[]
  totalChars: number
  totalMs: number
  skipped: string[]
}

/** 说话人 → 音色 key：旁白用项目配置（缺省官方旁白预设）；角色用 characters.voice_id */
async function resolveVoiceKey(line: DialogueLine, dramaId: number, narratorKey: string | null, userId: number) {
  if (line.speakerKind === 'narrator') {
    const [drama] = await db.select({ narratorVoiceId: schema.dramas.narratorVoiceId })
      .from(schema.dramas).where(eq(schema.dramas.id, dramaId)).limit(1)
    return drama?.narratorVoiceId || narratorKey || 'voice-narrator-quiet'
  }
  const rows = await db.select({ name: schema.characters.name, voiceId: schema.characters.voiceId })
    .from(schema.characters)
    .where(and(eq(schema.characters.dramaId, dramaId), isNull(schema.characters.deletedAt)))
  const hit = rows.find((c) => c.name === line.speaker || line.speaker.includes(c.name))
  if (hit?.voiceId) return hit.voiceId
  throw new Error(`角色「${line.speaker}」未绑定音色`)
}

/** 一镜配音主入口：清旧行→逐行合成→写 subtitles→sys_task 审计→成本入账 */
export async function dubStoryboard(storyboardId: number, user: AuthUser): Promise<StoryboardDubResult> {
  const [sb] = await db.select().from(schema.storyboards).where(eq(schema.storyboards.id, storyboardId)).limit(1)
  if (!sb) throw new Error('分镜不存在')
  const [ep] = await db.select({ dramaId: schema.episodes.dramaId }).from(schema.episodes).where(eq(schema.episodes.id, sb.episodeId)).limit(1)
  if (!ep?.dramaId) throw new Error('分镜未挂项目')
  const dramaId = ep.dramaId

  const lines = parseDialogue(sb.description)
  const skipped: string[] = []
  if (!lines.length) {
    skipped.push(`S${sb.storyboardNumber}：description 未解析到台词`)
    return { storyboardId, lines: [], totalChars: 0, totalMs: 0, skipped }
  }

  const attribution = await resolveWorkspaceAttribution({ dramaId, userId: user.id, workspaceId: user.workspaceId })
  const config = await getActiveConfig('tts', user.id, attribution.workspaceId)
  if (!config) throw new Error('未启用 TTS 服务，请先到「设置」页添加语音合成配置')

  const chars = dialogueCharCount(lines)
  const taskId = await db.transaction(async (tx) => {
    const params = await reserveTaskUsage(tx, attribution, {
      type: 'tts', provider: config.provider, model: config.model, userId: user.id,
      params: { chars, lines: lines.length, voiceSource: 'storyboard' },
    })
    const taskRes = await tx.insert(schema.sysTask).values({
      type: 'tts', storyboardId, episodeId: sb.episodeId, dramaId, userId: user.id,
      workspaceId: attribution.workspaceId,
      provider: config.provider, model: config.model, prompt: lines.map((l) => l.text).join('\n'),
      params: JSON.stringify(params), status: 'processing', createdAt: now(), updatedAt: now(),
    })
    return getInsertId(taskRes)
  })

  try {
    // 重配清旧放在预留之后，避免配额拒绝时旧字幕和媒体登记已被销毁。
    await invalidateStoryboardTranslations(storyboardId)
    const previous = await db.select({ audioPath: schema.subtitles.audioPath }).from(schema.subtitles)
      .where(and(eq(schema.subtitles.storyboardId, storyboardId), eq(schema.subtitles.status, 'completed')))
    for (const row of previous) await markMediaDeleted(row.audioPath)
    await db.delete(schema.subtitles).where(and(eq(schema.subtitles.storyboardId, storyboardId), eq(schema.subtitles.status, 'completed')))

    logTaskStart('TtsTask', 'storyboard-dub', { storyboardId, dramaId, lines: lines.length })
    const results: DubLineResult[] = []
    let totalMs = 0
    let firstError = ''
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      const seq = i + 1
      try {
        const voiceKey = await resolveVoiceKey(line, dramaId, null, user.id)
        const { result } = await synthesizeLine(line, seq, config, voiceKey, dramaId, user.id, sb.episodeId, { allowOverQuota: true }, attribution.workspaceId, attribution.workspaceType)
        results.push(result)
        totalMs += result.durationMs || 0
        await db.insert(schema.subtitles).values({
          dramaId, episodeId: sb.episodeId, storyboardId, seq: result.seq,
          speaker: line.speaker, speakerKind: line.speakerKind, text: line.text,
          audioPath: result.audioPath, durationMs: result.durationMs, ttsTaskId: taskId,
          status: 'completed', userId: user.id, createdAt: now(), updatedAt: now(),
        })
      } catch (err) {
        const msg = (err as Error).message
        if (!firstError) firstError = msg
        results.push({ seq, speaker: line.speaker, chars: [...line.text].length, audioPath: null, durationMs: null, status: 'failed', error: msg })
        await db.insert(schema.subtitles).values({
          dramaId, episodeId: sb.episodeId, storyboardId, seq,
          speaker: line.speaker, speakerKind: line.speakerKind, text: line.text,
          ttsTaskId: taskId, status: 'failed', error: msg, userId: user.id, createdAt: now(), updatedAt: now(),
        })
      }
    }

    const done = results.filter((r) => r.status === 'completed')
    const finalStatus = done.length ? 'completed' : 'failed'
    // 计费按成功合成的字符（失败行没消耗厂商额度）
    const billedChars = done.reduce((s, r) => s + r.chars, 0)
    if (billedChars) await recordTtsUsage(config.provider, config.model, billedChars, { userId: user.id, workspaceId: attribution.workspaceId ?? undefined, dramaId, episodeId: sb.episodeId, configId: config.configId, detail: `storyboard:${storyboardId}` })
    await finishNonMediaTask(taskId, finalStatus, firstError || null)

    if (done.length < lines.length) skipped.push(`S${sb.storyboardNumber}：${lines.length - done.length} 行失败（详见 subtitles.error）`)
    logTaskSuccess('TtsTask', 'storyboard-dub', { storyboardId, taskId, ok: done.length, failed: lines.length - done.length, chars: billedChars })
    return { storyboardId, lines: results, totalChars: billedChars, totalMs, skipped }
  } catch (err) {
    await finishNonMediaTask(taskId, 'failed', (err as Error).message)
    throw err
  }
}

/** 集级批量配音：逐镜顺序推进（镜内行并发由信号量限），累计结果 */
export async function dubEpisode(episodeId: number, user: AuthUser): Promise<{ results: StoryboardDubResult[]; totalChars: number; totalMs: number; skipped: string[] }> {
  const sbs = await db.select({ id: schema.storyboards.id, number: schema.storyboards.storyboardNumber })
    .from(schema.storyboards)
    .where(and(eq(schema.storyboards.episodeId, episodeId), isNull(schema.storyboards.deletedAt)))
    .orderBy(schema.storyboards.storyboardNumber)
  if (!sbs.length) throw new Error('本集还没有分镜，无法配音')
  const results: StoryboardDubResult[] = []
  const skipped: string[] = []
  for (const sb of sbs) {
    try {
      const r = await dubStoryboard(sb.id, user)
      results.push(r)
      skipped.push(...r.skipped)  // dubStoryboard 返回项已带 S镜号前缀，不再二次拼接
    } catch (err) {
      skipped.push(`S${sb.number}: ${(err as Error).message}`)
      results.push({ storyboardId: sb.id, lines: [], totalChars: 0, totalMs: 0, skipped: [(err as Error).message] })
    }
  }
  return {
    results,
    totalChars: results.reduce((s, r) => s + r.totalChars, 0),
    totalMs: results.reduce((s, r) => s + r.totalMs, 0),
    skipped,
  }
}
