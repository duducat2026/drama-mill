/**
 * U3 音频链路正向结构锁定：TTS 配音 → 智能字幕 → 混音后阶段
 * 与 legacy-audio-cleanliness.test.mjs 配对——这里锁「新链路必须在」，那边锁「旧设计不得复活」。
 */
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

test('dialogue-parser: 四类台词语法与旁白截断', () => {
  const src = read('src/utils/dialogue-parser.ts')
  assert.match(src, /export interface DialogueLine/)
  assert.match(src, /speakerKind: 'role' \| 'narrator'/)
  assert.match(src, /说\s*\\s\*\[:：\]/)
  assert.match(src, /旁白\|画外音/)
  assert.match(src, /export function parseDialogue/)
  assert.match(src, /export function dialogueCharCount/)
})

test('subtitle 纯函数：SRT CRLF 与集级时间轴常数', () => {
  const srt = read('src/utils/srt.ts')
  assert.match(srt, /join\('\\r\\n'\)/)
  assert.match(srt, /export function buildSrt/)
  assert.match(srt, /export function parseSrt/)
  const tl = read('src/utils/subtitle-timeline.ts')
  assert.match(tl, /CHARS_PER_SEC = 4\.5/)
  assert.match(tl, /LINE_GAP_MS = 80/)
  assert.match(tl, /export function computeEpisodeTimeline/)
})

test('tts-generation: 共享信号量并发闸 + sys_task tts 类型 + 失败行不计费', () => {
  const src = read('src/services/tts-generation.ts')
  const shared = read('src/services/tts-line.ts')
  assert.match(shared, /class Semaphore/)
  assert.match(shared, /GEN_MAX_CONCURRENT_TTS/)
  assert.match(src, /import \{ synthesizeLine, type DubLineResult \} from '\.\/tts-line\.js'/)
  assert.match(src, /type: 'tts'/)
  assert.match(src, /const billedChars = done\.reduce/)
  assert.match(src, /if \(billedChars\) await recordTtsUsage/)
  assert.match(src, /export async function dubStoryboard/)
  assert.match(src, /export async function dubEpisode/)
  // 旁白兜底音色与角色未绑定必须显式报错，不静默跳行
  assert.match(src, /voice-narrator-quiet/)
  assert.match(src, /未绑定音色/)
})

test('audio-mix: 混流命令形态与硬字幕降级链', () => {
  const src = read('src/services/audio-mix.ts')
  assert.match(src, /anullsrc=r=44100:cl=stereo/)
  assert.match(src, /-stream_loop', '-1/)
  assert.match(src, /adelay=/)
  assert.match(src, /amix=inputs=\$\{mixParts\.length\}:normalize=0:duration=first\[aout\]/)
  assert.match(src, /'-c:v', 'copy'/)
  assert.match(src, /export function detectCjkFont/)
  assert.match(src, /mov_text/)
  assert.match(src, /language=\$\{languageToIso6392\(subtitleLang\)\}/)
  assert.match(src, /subtitle_lang\?: LanguageSelection/)
  assert.match(src, /dub_lang\?: LanguageSelection/)
  assert.match(src, /await resolveLanguageTrack\(timeline\.cues, timeline\.subs/)
  assert.ok(src.indexOf('await resolveLanguageTrack(') < src.indexOf("buildAssetDir('merged'"))
  assert.doesNotMatch(src, /subsById/)
  assert.match(src, /降级软字幕/)
  // 产出新 video_merges 行，绝不回写 episodes.videoUrl
  assert.match(src, /db\.insert\(schema\.videoMerges\)/)
  assert.doesNotMatch(src, /schema\.episodes\)[\s\S]*videoUrl/)
})

test('merge 链路: effects 透传与后阶段链式调用（失败不推翻基础成片）', () => {
  const merge = read('src/routes/merge.ts')
  const svc = read('src/services/ffmpeg-merge.ts')
  assert.match(merge, /function parseEffects\(body: any\)/)
  assert.match(merge, /subtitle_lang: subtitleLang/)
  assert.match(merge, /dub_lang: dubLang/)
  assert.match(merge, /不支持的语言代码/)
  assert.match(merge, /BGM 必须为平台素材库内的文件/)
  assert.match(merge, /mergeEpisodeVideos\(episodeId, ep\.dramaId, storyboardIds, user\.id, effects\)/)
  assert.match(svc, /import \{ applyMergeEffects, type MergeEffects \} from '\.\/audio-mix\.js'/)
  assert.match(svc, /await applyMergeEffects\(mergeId, effects, userId\)/)
})

test('routes: voices 与 episodes-dub 挂载 + dubJobs 进程内任务表', () => {
  const index = read('src/index.ts')
  assert.match(index, /api\.route\('\/episodes', episodesDub\)/)
  assert.match(index, /api\.route\('\/voices', voices\)/)
  const dub = read('src/routes/episodes-dub.ts')
  assert.match(dub, /const dubJobs = new Map<number, DubJob>\(\)/)
  assert.match(dub, /app\.post\('\/:id\/dub'/)
  assert.match(dub, /app\.get\('\/:id\/srt'/)
  assert.match(dub, /app\.delete\('\/:id\/dub'/)
  const voices = read('src/routes/voices.ts')
  assert.match(voices, /app\.post\('\/upload'/)
  assert.match(voices, /app\.post\('\/ai'/)
  assert.match(voices, /app\.post\('\/bind'/)
  assert.match(voices, /app\.post\('\/narrator'/)
})

test('价链: tts serviceType / char 计费档 / 适配器注册表 fail-closed', () => {
  const ai = read('src/services/ai-config-shared.ts')
  assert.match(ai, /export type ServiceType = 'text' \| 'image' \| 'video' \| 'tts'/)
  assert.match(ai, /tts: \['dashscope', 'openai', 'token-plan'\]/)
  const catalog = read('src/services/model-catalog-price.ts')
  assert.match(catalog, /'char'/)
  const cost = read('src/services/cost.ts')
  assert.match(cost, /export async function recordTtsUsage/)
  assert.match(cost, /billingType !== 'char'/)
  assert.match(cost, /serviceType: 'tts'/)
  const registry = read('src/services/adapters/registry.ts')
  assert.match(registry, /export function getTTSAdapter\(provider: string\): TTSProviderAdapter/)
  assert.match(registry, /Unsupported TTS provider/)
  const probe = read('src/routes/ai-config-probe.ts')
  assert.match(probe, /serviceType === 'tts'\s*\?\s*'\/audio\/speech'/)
})

test('存储: audio 类目进入目录/统计/配额三处', () => {
  assert.match(read('src/utils/storage-core.ts'), /audio: process\.env\.AUDIO_PATH/)
  assert.match(read('src/services/storage-stats.ts'), /'audio'/)
  assert.match(read('src/services/storage-quota.ts'), /'audio'/)
})
