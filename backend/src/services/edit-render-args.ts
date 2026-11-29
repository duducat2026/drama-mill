/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U4 FFmpeg 纯参数构造：逐镜规范化 → 主轨拼接/转场 → 配音混流 → 字幕。 */
import type { EditCue, EditMedia, EditPlacementClip } from './edit-types.js'
import { languageToIso6392, type LanguageSelection } from './translate-types.js'

const sec = (us: number) => (us / 1_000_000).toFixed(6)
const xfadeName = (type: EditPlacementClip['transitionToNext']) => ({
  none: 'fade', dissolve: 'fade', fade_black: 'fadeblack', fade_white: 'fadewhite',
  wipe_left: 'wipeleft', wipe_right: 'wiperight',
}[type])

export function buildEditClipArgs(input: {
  clip: EditPlacementClip
  media: EditMedia
  outputAbs: string
  width: number
  height: number
}): string[] {
  const { clip, media } = input
  const sourceSec = sec(clip.sourceOutUs - clip.sourceInUs)
  const durationSec = sec(clip.durationUs)
  const transitionSec = sec(clip.transitionUs)
  const args = ['-y', '-ss', sec(clip.sourceInUs), '-t', sourceSec, '-i', media.abs]
  const audioIndex = media.hasAudio ? 0 : 1
  if (!media.hasAudio) args.push('-f', 'lavfi', '-t', sourceSec, '-i', 'anullsrc=r=48000:cl=stereo')

  const videoFilters = [
    `trim=duration=${sourceSec},setpts=(PTS-STARTPTS)/${clip.speed}`,
    `scale=${input.width}:${input.height}:force_original_aspect_ratio=decrease`,
    `pad=${input.width}:${input.height}:(ow-iw)/2:(oh-ih)/2:color=black`,
    'setsar=1,fps=30,format=yuv420p',
    `tpad=stop_mode=clone:stop_duration=${durationSec},trim=duration=${durationSec},setpts=PTS-STARTPTS`,
  ]
  if (clip.fadeInUs) videoFilters.push(`fade=t=in:st=0:d=${sec(clip.fadeInUs)}`)
  if (clip.fadeOutUs) videoFilters.push(`fade=t=out:st=${sec(clip.durationUs - clip.fadeOutUs)}:d=${sec(clip.fadeOutUs)}`)
  if (clip.transitionUs) videoFilters.push(`tpad=stop_mode=clone:stop_duration=${transitionSec}`)

  // U4 枚举限速在 0.5–2，全部处于 atempo 单过滤器支持区间。
  const atempo = clip.speed === 1 ? '' : `atempo=${clip.speed}`
  const volume = `volume='${clip.volume}+(${clip.volumeEnd - clip.volume})*min(t/${durationSec}\\,1)':eval=frame`
  const audioFilters = [
    `atrim=duration=${sourceSec},asetpts=PTS-STARTPTS`,
    ...(atempo ? [atempo] : []),
    volume,
    `apad=whole_dur=${durationSec},atrim=duration=${durationSec},asetpts=PTS-STARTPTS`,
    'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo',
  ]
  if (clip.fadeInUs) audioFilters.push(`afade=t=in:st=0:d=${sec(clip.fadeInUs)}`)
  if (clip.fadeOutUs) audioFilters.push(`afade=t=out:st=${sec(clip.durationUs - clip.fadeOutUs)}:d=${sec(clip.fadeOutUs)}`)
  return [
    ...args,
    '-filter_complex', `[0:v]${videoFilters.join(',')}[v];[${audioIndex}:a]${audioFilters.join(',')}[a]`,
    '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30',
    '-c:a', 'aac', '-ar', '48000', '-ac', '2',
    '-t', sec(clip.durationUs + clip.transitionUs), '-movflags', '+faststart', input.outputAbs,
  ]
}

export function buildEditTimelineArgs(input: { clips: string[]; placement: EditPlacementClip[]; outputAbs: string }): string[] {
  const args = input.clips.flatMap(clip => ['-i', clip])
  const filters: string[] = []
  const durationUs = input.placement[input.placement.length - 1].endUs
  input.clips.forEach((_, i) => {
    filters.push(`[${i}:v]settb=AVTB,setpts=PTS-STARTPTS[v${i}]`)
    filters.push(`[${i}:a]asetpts=PTS-STARTPTS,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a${i}]`)
  })

  // 逐边界构图：无转场直接 concat，有转场才 xfade；支持一段链中混合两种衔接。
  // cursorUs 始终是原工程累计时长（不含 outgoing 的补帧），因此转场不会压缩后续时间。
  let previous = 'v0'
  let cursorUs = 0
  for (let i = 0; i < input.placement.length - 1; i++) {
    const clip = input.placement[i]
    cursorUs += clip.durationUs
    const next = `vx${i}`
    if (clip.transitionToNext === 'none') {
      filters.push(`[${previous}][v${i + 1}]concat=n=2:v=1:a=0[${next}]`)
    } else {
      filters.push(`[${previous}][v${i + 1}]xfade=transition=${xfadeName(clip.transitionToNext)}:duration=${sec(clip.transitionUs)}:offset=${sec(cursorUs)}[${next}]`)
    }
    previous = next
  }
  filters.push(`[${previous}]null[vout]`)
  const audioLabels = input.placement.map((_, i) => `[a${i}]`).join('')
  filters.push(`${audioLabels}concat=n=${input.placement.length}:v=0:a=1[aout]`)
  return [
    '-y', ...args, '-filter_complex', filters.join(';'), '-map', '[vout]', '-map', '[aout]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30',
    '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-t', sec(durationUs), '-movflags', '+faststart', input.outputAbs,
  ]
}

export function buildEditDubArgs(input: {
  baseAbs: string
  outputAbs: string
  durationUs: number
  dubs: { cue: EditCue; abs: string }[]
}): string[] {
  const durationSec = sec(input.durationUs)
  const args = ['-y', '-i', input.baseAbs]
  for (const dub of input.dubs) {
    args.push('-ss', sec(dub.cue.audioSourceOffsetUs), '-t', sec(dub.cue.sourceEndUs - dub.cue.sourceStartUs), '-i', dub.abs)
  }
  const filters = [`[0:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atrim=duration=${durationSec},asetpts=PTS-STARTPTS[base]`]
  const mix = ['[base]']
  input.dubs.forEach((dub, i) => {
    const delay = Math.round(dub.cue.startUs / 1000)
    filters.push(`[${i + 1}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,atempo=${dub.cue.speed},adelay=${delay}|${delay},apad=whole_dur=${durationSec},atrim=duration=${durationSec},asetpts=PTS-STARTPTS[dub${i}]`)
    mix.push(`[dub${i}]`)
  })
  filters.push(`${mix.join('')}amix=inputs=${mix.length}:normalize=0:duration=first:dropout_transition=0[aout]`)
  return [
    ...args, '-filter_complex', filters.join(';'), '-map', '0:v:0', '-map', '[aout]',
    '-c:v', 'copy', '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-t', durationSec,
    '-movflags', '+faststart', input.outputAbs,
  ]
}

function escapeFilterPath(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'")
}

export function buildEditHardSubtitleArgs(srcAbs: string, srtAbs: string, outAbs: string, font: { name: string; dir: string }): string[] {
  const style = `:force_style='FontName=${font.name},FontSize=15,PrimaryColour=&HFFFFFF&,Outline=1'`
  const fontsdir = `:fontsdir=${escapeFilterPath(font.dir)}`
  return ['-y', '-i', srcAbs, '-i', srtAbs, '-vf', `subtitles=${escapeFilterPath(srtAbs)}${fontsdir}${style}`, '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', outAbs]
}

export function buildEditSoftSubtitleArgs(
  srcAbs: string, srtAbs: string, outAbs: string, subtitleLang?: LanguageSelection | null,
): string[] {
  return ['-y', '-i', srcAbs, '-i', srtAbs, '-map', '0', '-map', '1:0', '-c', 'copy', '-c:s', 'mov_text', '-metadata:s:s:0', `language=${languageToIso6392(subtitleLang)}`, '-movflags', '+faststart', outAbs]
}
