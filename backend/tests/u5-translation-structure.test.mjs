/*
 * U5 共享内核结构锁定：源 ID、stale、TTS 共用、语言轨道与审计递归脱敏。
 */
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

test('字幕时间轴与 SRT 回写只按 sourceSubtitleId 关联', () => {
  const timeline = read('src/utils/subtitle-timeline.ts')
  assert.match(timeline, /sourceSubtitleId\?: number/)
  assert.match(timeline, /sourceSeq\?: number/)
  assert.match(timeline, /sourceSubtitleId: line\.sourceSubtitleId/)
  const service = read('src/services/subtitle-service.ts')
  assert.match(service, /sourceSubtitleId: s\.id/)
  assert.match(service, /a\.seq - b\.seq \|\| a\.id - b\.id/)
  assert.match(service, /cue\.sourceSubtitleId/)
  assert.doesNotMatch(service, /\$\{s\.storyboardId\}\|\$\{s\.text\}/)
})

test('U3 重配/清空/分镜描述变更先失效译文与目标语音', () => {
  const source = read('src/services/translate-source.ts')
  assert.match(source, /createHash\('sha256'\)/)
  assert.match(source, /status: 'stale'/)
  assert.match(source, /audioStatus: 'stale'/)
  assert.match(source, /invalidateStoryboardTranslations/)
  assert.match(source, /invalidateEpisodeTranslations/)
  const tts = read('src/services/tts-generation.ts')
  assert.ok(tts.indexOf('invalidateStoryboardTranslations(storyboardId)') < tts.indexOf('db.delete(schema.subtitles)'))
  const subtitles = read('src/services/subtitle-service.ts')
  assert.ok(subtitles.indexOf('invalidateEpisodeTranslations(episodeId)') < subtitles.indexOf('db.delete(schema.subtitles)'))
  const route = read('src/routes/storyboards.ts')
  assert.match(route, /body\.description !== storyboard\.description/)
  assert.match(route, /invalidateStoryboardTranslations\(id\)/)
})

test('TTS 单行合成抽到共享文件并保留并发闸与租户落盘', () => {
  const shared = read('src/services/tts-line.ts')
  assert.match(shared, /class Semaphore/)
  assert.match(shared, /GEN_MAX_CONCURRENT_TTS/)
  assert.match(shared, /export async function loadVoiceRow/)
  assert.match(shared, /export async function synthesizeLine/)
  assert.match(shared, /buildAssetDir\('audio', userId, dramaId\)/)
  assert.match(shared, /probeAudioMs/)
  const generation = read('src/services/tts-generation.ts')
  assert.match(generation, /from '\.\/tts-line\.js'/)
  assert.match(generation, /episodeId: sb\.episodeId/)
})

test('统一语言轨道对缺译文、stale、语音文本与 50ms 时长差失败关闭', () => {
  const src = read('src/services/language-track.ts')
  assert.match(src, /export async function resolveLanguageTrack/)
  assert.match(src, /TRANSLATION_INCOMPLETE/)
  assert.match(src, /TRANSLATION_STALE/)
  assert.match(src, /AUDIO_STALE/)
  assert.match(src, /AUDIO_DURATION_MISMATCH/)
  assert.match(src, /AUDIO_OVERFLOW_TOLERANCE_MS = 50/)
  assert.match(src, /row\.audioText !== row\.text/)
  assert.match(src, /row\.sourceHash !== currentHash/)
  assert.match(src, /fs\.realpathSync/)
  assert.match(src, /static\/audio\/\$\{options\.userId\}\/\$\{options\.dramaId\}\//)
})

test('审计递归脱敏嵌套台词、译文与语音正文', () => {
  const src = read('src/middleware/audit.ts')
  assert.ok(src.includes('const TEXT_KEY = /^(text|source_text|audio_text)$/'))
  assert.match(src, /function redactValue/)
  assert.match(src, /Array\.isArray\(value\)/)
  assert.match(src, /redactValue\(item, depth \+ 1\)/)
  assert.match(src, /redactValue\(JSON\.parse\(raw\)\)/)
  assert.ok(src.indexOf('const clone = c.req.raw.clone()') < src.indexOf('await next()'))
  assert.match(src, /detailPromise = clone\.text\(\)/)
})
