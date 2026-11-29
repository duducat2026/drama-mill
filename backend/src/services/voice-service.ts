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
 * U3 音色三来源服务（voices 表统一登记，key 引用）：
 * - preset：官方预设（种子入库，user_id NULL，只读不可删）
 * - ai：角色小传 → 文本模型产音色描述 → 样音用相近预置音色合成试听（本期不做厂商音色克隆）
 * - upload：用户上传音频 → ffmpeg 抽音轨裁 3~10s 校验 → 仅试听/管理用途，
 *   合成仍需厂商 voice_ref（未设置时配音端点报「不支持合成」）
 */
import fs from 'fs'
import path from 'path'
import { and, eq, isNull, or } from 'drizzle-orm'
import { v4 as uuid } from 'uuid'
import { Agent } from '@mastra/core/agent'
import { db, getInsertId, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { buildAssetDir, getAbsolutePath, staticRelPath } from '../utils/storage.js'
import { runFfmpeg, runFfprobe } from '../utils/ffmpeg.js'
import { createTextModel } from '../agents/index.js'
import { withTextSlot } from '../utils/rate-config.js'
import { getActiveConfig, getTextConfig } from './ai.js'
import { getTTSAdapter } from './adapters/registry.js'
import { recordTextUsageFromResult } from './cost.js'
import type { AuthUser } from './auth.js'
import { markMediaDeleted, registerMediaFile } from './media-registry.js'
import { ensureWorkspaceCapacityFor } from './workspace-quota.js'
import { getWorkspaceContext } from './workspace-context.js'
import { getProjectForActor } from './project-access.js'
import { workspacesEnabled } from '../utils/workspace-scope.js'

const UPLOAD_MIN_MS = 3_000
const UPLOAD_MAX_MS = 12_000 // 裁剪上限（含探测余量）

/** 音色列表：官方预设 + 当前工作室可见音色；个人工作室兼容旧 user-only 行。 */
export async function listVoices(user: AuthUser) {
  const owned = user.workspaceId == null
    ? eq(schema.voices.userId, user.id)
    : user.workspaceType === 'personal'
      ? and(eq(schema.voices.userId, user.id), or(isNull(schema.voices.workspaceId), eq(schema.voices.workspaceId, user.workspaceId)))!
      : eq(schema.voices.workspaceId, user.workspaceId)
  const rows = await db.select().from(schema.voices)
    .where(and(or(isNull(schema.voices.userId), owned), isNull(schema.voices.deletedAt)))
  return {
    preset: rows.filter((v) => v.origin === 'official'),
    mine: rows.filter((v) => v.origin !== 'official'),
  }
}

async function insertVoice(user: AuthUser, values: {
  key: string; name: string; kind: string; provider?: string | null; voiceRef?: string | null
  description?: string | null; samplePath?: string | null
}) {
  const res = await db.insert(schema.voices).values({
    key: values.key, name: values.name, kind: values.kind,
    provider: values.provider ?? null, voiceRef: values.voiceRef ?? null,
    description: values.description ?? null, samplePath: values.samplePath ?? null,
    origin: 'created', userId: user.id,
    workspaceId: workspacesEnabled() ? user.workspaceId ?? null : null,
    createdAt: now(), updatedAt: now(),
  })
  return getInsertId(res)
}

async function assertCharacterAccess(user: AuthUser, character: { dramaId: number | null; userId: number | null }) {
  if (!character.dramaId) {
    if (character.userId !== user.id) throw new Error('无权修改该角色')
    return
  }
  if (!workspacesEnabled()) {
    const [drama] = await db.select({ userId: schema.dramas.userId }).from(schema.dramas)
      .where(eq(schema.dramas.id, character.dramaId)).limit(1)
    if (!drama || drama.userId !== user.id) throw new Error('无权修改该角色')
    return
  }
  const workspace = user.workspaceId ? await getWorkspaceContext(user.id, user.workspaceId) : null
  if (!workspace) throw new Error('工作室权限已失效')
  await getProjectForActor({ user, workspace }, character.dramaId, 'edit')
}

/** 音频时长（毫秒）；探测失败返回 null */
async function probeAudioMs(absPath: string): Promise<number | null> {
  try {
    const out = await runFfprobe(['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', absPath])
    const sec = Number(out.trim())
    return Number.isFinite(sec) && sec > 0 ? Math.round(sec * 1000) : null
  } catch {
    return null
  }
}

/** 上传样音入库：转 mp3 + 裁前 12s，3~10s 有效窗校验 */
export async function importUploadVoice(user: AuthUser, input: { name?: string; buffer: Buffer; srcExt: string }) {
  if (!input.buffer?.length) throw new Error('上传音频为空')
  const name = (input.name || '').trim().slice(0, 120) || '上传音色样本'
  const dir = buildAssetDir('audio', user.id, null)
  const srcAbs = path.join(dir, `src_${uuid()}${input.srcExt}`)
  const outName = `${uuid()}.mp3`
  const outAbs = path.join(dir, outName)
  let samplePath: string | null = null
  let registered = false
  try {
    await ensureWorkspaceCapacityFor(
      { userId: user.id, workspaceId: user.workspaceId }, input.buffer.length + 256 * 1024,
    )
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(srcAbs, input.buffer)
    await runFfmpeg(['-y', '-i', srcAbs, '-vn', '-t', String(UPLOAD_MAX_MS / 1000), '-acodec', 'libmp3lame', '-q:a', '4', outAbs], 120_000)
    const ms = await probeAudioMs(outAbs)
    if (ms === null) throw new Error('音频探测失败，可能不是有效音频文件')
    if (ms < UPLOAD_MIN_MS) throw new Error(`样音有效时长不足 3 秒（实测 ${(ms / 1000).toFixed(1)}s）`)
    const key = `voice-up-${uuid().slice(0, 8)}`
    samplePath = staticRelPath('audio', `${user.id}/unassigned`, outName)
    await registerMediaFile(samplePath, { userId: user.id, workspaceId: user.workspaceId })
    registered = true
    const id = await insertVoice(user, {
      key, name, kind: 'upload',
      description: `用户上传样音（${(ms / 1000).toFixed(1)}s），仅供试听登记；合成配音需厂商音色`,
      samplePath,
    })
    return { id, key, duration_ms: ms }
  } catch (err) {
    if (registered && samplePath) {
      await markMediaDeleted(samplePath).catch(() => {})
      fs.rmSync(outAbs, { force: true })
    }
    throw err
  } finally {
    fs.rmSync(srcAbs, { force: true })
  }
}

/** AI 生成音色：小传/外貌 → 文本模型产音色描述；有 TTS 配置时再合成一句样音试听 */
export async function generateAiVoice(user: AuthUser, input: { name?: string; character_id?: number; brief?: string }) {
  const name = (input.name || '').trim().slice(0, 120)
  let brief = (input.brief || '').trim().slice(0, 800)
  if (!brief && input.character_id) {
    const [ch] = await db.select().from(schema.characters).where(eq(schema.characters.id, Number(input.character_id))).limit(1)
    if (!ch) throw new Error('角色不存在')
    await assertCharacterAccess(user, ch)
    brief = [ch.name, ch.role, ch.personality, ch.appearance, ch.biography].filter(Boolean).join('；')
  }
  if (!brief && !name) throw new Error('请提供角色或音色小传')

  const textConfig = await getTextConfig(user.id, user.workspaceId)
  const model = createTextModel(textConfig, textConfig.model, 300)
  const agent = new Agent({
    id: 'voice-describer',
    name: 'voice-describer',
    instructions: '你是选角导演。根据角色小传推断声线（性别、年龄段、音色质感、语速、气质），产出一段 40~80 字中文音色描述，再另起一行以「样音：」开头写一句 15 字内的试听台词。只输出这两行，不要解释。',
    model,
  })
  const result = await withTextSlot(() => agent.generate(
    [{ role: 'user', content: `角色小传：${brief || name}` }],
    { maxSteps: 1 },
  ))
  await recordTextUsageFromResult(result, { provider: textConfig.provider, model: textConfig.model }, {
    userId: user.id, workspaceId: user.workspaceId, configId: textConfig.configId,
  })
  const raw = (result.text || '').trim()
  const descLine = raw.split('\n').find((l) => !l.startsWith('样音')) || raw
  const sampleLine = (raw.split('样音：')[1] || raw.split('样音:')[1] || '').trim()
  const description = descLine.replace(/^[-\s]+/, '').slice(0, 300)
  if (!description) throw new Error('音色描述生成失败，请重试')

  const key = `voice-ai-${uuid().slice(0, 8)}`
  let provider: string | null = null
  let voiceRef: string | null = null
  let samplePath: string | null = null
  const ttsConfig = await getActiveConfig('tts', user.id, user.workspaceId)
  if (ttsConfig && sampleLine) {
    try {
      await ensureWorkspaceCapacityFor({ userId: user.id, workspaceId: user.workspaceId }, 256 * 1024)
      provider = ttsConfig.provider
      voiceRef = 'Cherry'
      const out = await getTTSAdapter(ttsConfig.provider).synthesize(ttsConfig, { text: sampleLine.slice(0, 60), voice: voiceRef, format: 'mp3' })
      const buf = out.audioBuffer || (out.audioUrl ? Buffer.from(await (await fetch(out.audioUrl)).arrayBuffer()) : null)
      if (buf?.length) {
        const dir = buildAssetDir('audio', user.id, null)
        fs.mkdirSync(dir, { recursive: true })
        const filename = `${uuid()}.mp3`
        fs.writeFileSync(path.join(dir, filename), buf)
        samplePath = staticRelPath('audio', `${user.id}/unassigned`, filename)
        await registerMediaFile(samplePath, { userId: user.id, workspaceId: user.workspaceId })
      }
    } catch {
      provider = null // 样音合成失败不阻断音色登记
      samplePath = null
    }
  }
  const id = await insertVoice(user, { key, name: name || description.slice(0, 20), kind: 'ai', provider, voiceRef, description, samplePath })
  return { id, key, description, sample_path: samplePath }
}

/** 角色绑定音色：写 characters.voice_id（voices.key）；传空解绑 */
export async function bindCharacterVoice(user: AuthUser, characterId: number, voiceKey: string | null) {
  const [ch] = await db.select().from(schema.characters).where(eq(schema.characters.id, characterId)).limit(1)
  if (!ch || ch.deletedAt) throw new Error('角色不存在')
  await assertCharacterAccess(user, ch)
  let key: string | null = null
  if (voiceKey) {
    const rows = await db.select().from(schema.voices)
      .where(and(eq(schema.voices.key, voiceKey.trim()), isNull(schema.voices.deletedAt)))
    const hit = rows.find((v) => v.userId === null || (user.workspaceId != null
      ? user.workspaceType === 'personal'
        ? v.userId === user.id && (v.workspaceId == null || v.workspaceId === user.workspaceId)
        : v.workspaceId === user.workspaceId
      : v.userId === user.id))
    if (!hit) throw new Error('音色不存在或无权限')
    key = hit.key
  }
  await db.update(schema.characters).set({ voiceId: key, updatedAt: now() }).where(eq(schema.characters.id, characterId))
  return { character_id: characterId, voice_id: key }
}

/** 删除音色（软删；官方预设拒删） */
export async function deleteVoice(user: AuthUser, id: number) {
  const [row] = await db.select().from(schema.voices).where(eq(schema.voices.id, id)).limit(1)
  if (!row || row.deletedAt) throw new Error('音色不存在')
  if (row.userId === null || row.origin === 'official') throw new Error('官方预设音色不可删除')
  if (row.userId !== user.id) throw new Error('无权删除他人音色')
  if (workspacesEnabled() && user.workspaceType === 'team' && row.workspaceId !== user.workspaceId) {
    throw new Error('无权删除其他工作室音色')
  }
  await db.update(schema.voices).set({ deletedAt: now(), updatedAt: now() }).where(eq(schema.voices.id, id))
  if (row.samplePath) {
    await markMediaDeleted(row.samplePath)
    try { fs.rmSync(getAbsolutePath(row.samplePath), { force: true }) } catch { /* 样音残留不阻断 */ }
  }
  return { id: row.id }
}
