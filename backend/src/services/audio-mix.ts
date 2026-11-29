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
 * U3 混音/字幕后阶段：在既有拼接成片之上追加——
 * pass1 配音+BGM 混流（视频流拷贝只重编音频）、pass2 硬字幕烧录或软字幕内封。
 * 产出新的 video_merges 行（原无声成片保留）；硬字幕不可用（无 libass/无 CJK 字体）
 * 自动降级软字幕版并在结果列 warnings，绝不静默出豆腐块。
 */
import fs from 'fs'
import path from 'path'
import { eq } from 'drizzle-orm'
import { v4 as uuid } from 'uuid'
import { db, getInsertId, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { buildAssetDir, getAbsolutePath, tenantNestedPath } from '../utils/storage.js'
import { runFfmpeg, runFfprobe } from '../utils/ffmpeg.js'
import { logTaskStart, logTaskSuccess, logTaskWarn } from '../utils/task-logger.js'
import { buildEpisodeSubtitleTimeline } from './subtitle-service.js'
import { buildSrt } from '../utils/srt.js'
import { resolveLanguageTrack } from './language-track.js'
import { languageToIso6392, type LanguageSelection } from './translate-types.js'
import { registerMediaFile } from './media-registry.js'
import { ensureWorkspaceCapacityFor } from './workspace-quota.js'
import {
  estimateStoredOutputBytes, VIDEO_OUTPUT_MULTIPLIER, VIDEO_OUTPUT_OVERHEAD_BYTES,
} from './workspace-output.js'

export interface MergeEffects {
  dub: boolean
  subtitle: 'none' | 'hard' | 'soft'
  subtitle_lang?: LanguageSelection | null
  dub_lang?: LanguageSelection | null
  bgm_path?: string
  bgm_volume?: number   // 0~1，缺省 0.25
}

const CJK_FONT_CANDIDATES = [
  { path: '/System/Library/Fonts/PingFang.ttc', name: 'PingFang SC' },
  // macOS 新系统/精简安装可能无 PingFang，Supplemental 的宋体随系统标配
  { path: '/System/Library/Fonts/Supplemental/Songti.ttc', name: 'Songti SC' },
  { path: '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', name: 'Noto Sans CJK SC' },
  { path: '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc', name: 'Noto Sans CJK SC' },
  { path: '/usr/share/fonts/wqy-microhei/wqy-microhei.ttc', name: 'WenQuanYi Micro Hei' },
  { path: '/usr/share/fonts/truetype/wqy/wqy-microhei.ttc', name: 'WenQuanYi Micro Hei' },
]

/** 硬字幕字体探测：SUBTITLE_FONTS_DIR 优先（目录内首个 ttf/ttc/otf），再走平台常见路径；未命中返回 null */
export function detectCjkFont(): { name: string; dir: string } | null {
  const custom = (process.env.SUBTITLE_FONTS_DIR || '').trim()
  if (custom && fs.existsSync(custom)) {
    try {
      const hit = fs.readdirSync(custom).find((f) => /\.(ttf|ttc|otf)$/i.test(f))
      if (hit) return { name: path.parse(hit).name, dir: custom }
    } catch { /* 目录不可读视为未命中 */ }
  }
  for (const c of CJK_FONT_CANDIDATES) {
    if (fs.existsSync(c.path)) return { name: c.name, dir: path.dirname(c.path) }
  }
  return null
}

/** subtitles 滤镜文件名转义（冒号/单引号） */
function escapeFilterPath(p: string): string {
  return p.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'")
}

/**
 * 配音/BGM 混流命令纯拼装（结构测试主战场）：
 * 输入序 = [0]成片 →（无音轨时 [1]lavfi 静音底）→（BGM）→ 各配音行；
 * amix normalize=0 保对白响度，duration=first 以成片时长收口。
 */
export function buildDubMixArgs(input: {
  mergedAbs: string
  outAbs: string
  durationSec: number
  hasBaseAudio: boolean
  dubs: { abs: string; startMs: number }[]
  bgmAbs?: string | null
  bgmVolume?: number
}): string[] {
  const args: string[] = ['-y', '-i', input.mergedAbs]
  let idx = 1
  let baseLabel: string
  if (input.hasBaseAudio) {
    baseLabel = '[0:a]'
  } else {
    args.push('-f', 'lavfi', '-t', String(Math.max(1, Math.ceil(input.durationSec))), '-i', 'anullsrc=r=44100:cl=stereo')
    baseLabel = `[${idx}:a]`
    idx++
  }
  if (input.bgmAbs) {
    args.push('-stream_loop', '-1', '-t', String(Math.max(1, Math.ceil(input.durationSec))), '-i', input.bgmAbs)
  }
  const bgmIdx = input.bgmAbs ? idx++ : -1
  const dubIdx: number[] = []
  for (const d of input.dubs) { args.push('-i', d.abs); dubIdx.push(idx++) }

  const filters: string[] = [`${baseLabel}aformat=sample_rates=44100:channel_layouts=stereo[base]`]
  const mixParts = ['[base]']
  input.dubs.forEach((d, i) => {
    filters.push(`[${dubIdx[i]}:a]aformat=sample_rates=44100:channel_layouts=stereo,adelay=${Math.max(0, Math.round(d.startMs))}|${Math.max(0, Math.round(d.startMs))}[d${i}]`)
    mixParts.push(`[d${i}]`)
  })
  if (bgmIdx >= 0) {
    const vol = Math.min(1, Math.max(0, input.bgmVolume ?? 0.25))
    filters.push(`[${bgmIdx}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${vol}[bgm]`)
    mixParts.push('[bgm]')
  }
  filters.push(`${mixParts.join('')}amix=inputs=${mixParts.length}:normalize=0:duration=first[aout]`)
  args.push('-filter_complex', filters.join(';'), '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', input.outAbs)
  return args
}

/** 硬字幕烧录命令（重编码视频） */
function buildHardSubArgs(srcAbs: string, srtAbs: string, outAbs: string, font: { name: string; dir: string } | null): string[] {
  const style = font ? `:force_style='FontName=${font.name},FontSize=15,PrimaryColour=&HFFFFFF&,Outline=1'` : ''
  const fontsdir = font ? `:fontsdir=${escapeFilterPath(font.dir)}` : ''
  return ['-y', '-i', srcAbs, '-vf', `subtitles=${escapeFilterPath(srtAbs)}${fontsdir}${style}`, '-c:a', 'copy', '-movflags', '+faststart', outAbs]
}

/** 软字幕内封命令（全流拷贝 + mov_text 字幕轨） */
export function buildSoftSubArgs(
  srcAbs: string, srtAbs: string, outAbs: string, subtitleLang?: LanguageSelection | null,
): string[] {
  return ['-y', '-i', srcAbs, '-i', srtAbs, '-map', '0', '-map', '1:0', '-c', 'copy', '-c:s', 'mov_text', '-metadata:s:s:0', `language=${languageToIso6392(subtitleLang)}`, '-movflags', '+faststart', outAbs]
}

async function hasAudio(abs: string): Promise<boolean> {
  try {
    const out = await runFfprobe(['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', abs])
    return out.includes('audio')
  } catch {
    return false
  }
}

export interface EffectsOutcome {
  merge_id: number
  warnings: string[]
  subtitle_mode: 'hard' | 'soft' | 'none'
}

/**
 * 后阶段主入口：base 拼接成片行 + effects → 混音/字幕 → 新 video_merges 行。
 * 由 merge 路由在拼接完成后链式调用（同租户存储布局）。
 */
export async function applyMergeEffects(baseMergeId: number, effects: MergeEffects, userId: number | null): Promise<EffectsOutcome | null> {
  const needAudio = effects.dub || Boolean(effects.bgm_path)
  const needSub = effects.subtitle === 'hard' || effects.subtitle === 'soft'
  if (!needAudio && !needSub) return null

  const [base] = await db.select().from(schema.videoMerges).where(eq(schema.videoMerges.id, baseMergeId)).limit(1)
  if (!base?.mergedUrl || base.status !== 'completed') throw new Error('基础成片尚未就绪')
  const mergedAbs = getAbsolutePath(base.mergedUrl)
  if (!fs.existsSync(mergedAbs)) throw new Error('基础成片文件不存在，请重新拼接')
  const episodeId = base.episodeId || 0
  const dramaId = base.dramaId || 0
  const estimatedOutput = estimateStoredOutputBytes([base.mergedUrl], {
    multiplier: VIDEO_OUTPUT_MULTIPLIER, overheadBytes: VIDEO_OUTPUT_OVERHEAD_BYTES,
  })
  await ensureWorkspaceCapacityFor({
    userId: userId ?? base.userId, dramaId,
  }, estimatedOutput)

  logTaskStart('AudioMix', 'apply', { baseMergeId, episodeId, dub: effects.dub, subtitle: effects.subtitle, bgm: Boolean(effects.bgm_path) })

  const timeline = needSub || effects.dub
    ? await buildEpisodeSubtitleTimeline(episodeId)
    : { cues: [], warnings: [] as string[], subs: [] as typeof schema.subtitles.$inferSelect[] }
  const cues = await resolveLanguageTrack(timeline.cues, timeline.subs, {
    episodeId, dramaId, userId: userId ?? base.userId ?? 0,
    subtitleLang: effects.subtitle_lang, dubLang: effects.dub_lang,
  })
  const warnings: string[] = [...timeline.warnings]

  const dubs: { abs: string; startMs: number }[] = []
  for (const cue of cues) {
    if (!cue.audioPath) continue
    const abs = getAbsolutePath(cue.audioPath)
    if (fs.existsSync(abs)) dubs.push({ abs, startMs: cue.startMs })
  }
  if (effects.dub && !dubs.length) warnings.push('未找到可用配音文件，成片保持原声')

  const bgmAbs = effects.bgm_path ? getAbsolutePath(effects.bgm_path) : null
  if (bgmAbs && !fs.existsSync(bgmAbs)) throw new Error('BGM 文件不存在')

  const outputDir = buildAssetDir('merged', userId, dramaId)
  fs.mkdirSync(outputDir, { recursive: true })
  const finalAbs = path.join(outputDir, `${uuid()}.mp4`)
  const tempDir = path.join(outputDir, 'tmp-mix')
  fs.mkdirSync(tempDir, { recursive: true })
  const cleanup: string[] = []

  try {
    let workAbs = mergedAbs
    const durationSec = base.duration || 0

    // pass1：配音 + BGM 混流（视频流拷贝）
    if ((effects.dub && dubs.length) || bgmAbs) {
      const mixed = path.join(tempDir, `${uuid()}_mix.mp4`)
      await runFfmpeg(buildDubMixArgs({
        mergedAbs: workAbs, outAbs: mixed, durationSec,
        hasBaseAudio: await hasAudio(workAbs),
        dubs: effects.dub ? dubs : [],
        bgmAbs, bgmVolume: effects.bgm_volume,
      }), 20 * 60_000)
      cleanup.push(mixed)
      workAbs = mixed
    }

    // pass2：字幕（硬优先，字体/libass 不可用降级软字幕）
    let subtitleMode: EffectsOutcome['subtitle_mode'] = 'none'
    if (needSub && cues.length) {
      const srtAbs = path.join(tempDir, `${uuid()}.srt`)
      fs.writeFileSync(srtAbs, buildSrt(cues), 'utf8')
      cleanup.push(srtAbs)
      const font = detectCjkFont()
      if (effects.subtitle === 'hard' && font) {
        const burned = path.join(tempDir, `${uuid()}_hard.mp4`)
        try {
          await runFfmpeg(buildHardSubArgs(workAbs, srtAbs, burned, font), 30 * 60_000)
          cleanup.push(burned)
          workAbs = burned
          subtitleMode = 'hard'
        } catch (err) {
          warnings.push(`硬字幕烧录失败已降级软字幕: ${(err as Error).message.slice(0, 160)}`)
        }
      } else if (effects.subtitle === 'hard') {
        warnings.push('未探测到 CJK 字体（可设 SUBTITLE_FONTS_DIR 或安装 fonts-noto-cjk），已降级软字幕')
      }
      if (subtitleMode !== 'hard') {
        const muxed = path.join(tempDir, `${uuid()}_soft.mp4`)
        await runFfmpeg(buildSoftSubArgs(workAbs, srtAbs, muxed, effects.subtitle_lang), 10 * 60_000)
        cleanup.push(muxed)
        workAbs = muxed
        subtitleMode = 'soft'
      }
    } else if (needSub) {
      warnings.push('无可用字幕行，成片未带字幕')
    }

    fs.copyFileSync(workAbs, finalAbs)
  } finally {
    for (const f of cleanup) { try { fs.rmSync(f, { force: true }) } catch { /* 中间产物残留不阻断 */ } }
    try { fs.rmdirSync(tempDir) } catch { /* 非空/不存在忽略 */ }
  }

  const rel = `static/merged/${tenantNestedPath(userId, dramaId)}/${path.basename(finalAbs)}`
  await registerMediaFile(rel, { userId, dramaId, episodeId })
  const ts = now()
  const res = await db.insert(schema.videoMerges).values({
    episodeId, dramaId, userId,
    title: base.title || null,
    provider: 'ffmpeg',
    model: `ffmpeg-${effects.dub ? 'dub-' : ''}${warnings.length ? 'srt' : 'mux'}`,
    status: 'completed',
    scenes: base.scenes,
    mergedUrl: rel,
    duration: base.duration,
    createdAt: ts,
    completedAt: ts,
  })
  const mergeId = getInsertId(res)
  logTaskSuccess('AudioMix', 'apply', { baseMergeId, mergeId, dubs: dubs.length, warnings: warnings.length })
  return { merge_id: mergeId, warnings, subtitle_mode: cues.length && needSub ? (warnings.some((w) => w.includes('降级')) ? 'soft' : (effects.subtitle === 'hard' ? 'hard' : 'soft')) : 'none' }
}
