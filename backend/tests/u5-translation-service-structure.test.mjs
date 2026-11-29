/*
 * U5 翻译服务结构锁定：非媒体任务、批次、乐观锁、SRT、目标语音与路由。
 */
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

test('非媒体任务直接落库并按 episode 行锁互斥', () => {
  const src = read('src/services/nonmedia-task.ts')
  assert.match(src, /export async function createNonMediaTask/)
  assert.match(src, /executor\.insert\(schema\.sysTask\)/)
  assert.match(src, /\.for\('update'\)/)
  assert.match(src, /eq\(schema\.sysTask\.type, type\)/)
  assert.doesNotMatch(src, /from '\.\/generation-queue\.js'/)
})

test('翻译批次最多 20 行、严格 JSON、最多三次调用且按实际 usage 记账', () => {
  const src = read('src/services/translate-runner.ts')
  assert.match(src, /MAX_BATCH_SIZE = 20/)
  assert.match(src, /parseTranslationPayload/)
  assert.match(src, /attempt < 3/)
  assert.match(src, /recordTextUsageFromResult/)
  assert.match(src, /eq\(schema\.subtitleTranslations\.status, 'translating'\)/)
  assert.match(src, /eq\(schema\.subtitleTranslations\.sourceHash, row\.sourceHash\)/)
  assert.doesNotMatch(src, /prompt: lines\.map|prompt: JSON\.stringify\(valid/)
})

test('源字幕必须整集完成才允许翻译，避免只翻译部分行', () => {
  const src = read('src/services/translate-runner.ts')
  assert.match(src, /if \(!sources\.length \|\| sources\.some\(\(row\) => row\.status !== 'completed'\)\)/)
  assert.match(src, /throw new OverseasError\('SOURCE_SUBTITLES_NOT_READY'\)/)
})

test('人工编辑校验源 hash 与更新时间，并只失效旧语音', () => {
  const src = read('src/services/translate-crud.ts')
  assert.match(src, /expected_source_hash !== currentHash/)
  assert.match(src, /expected_updated_at !== row\.updatedAt/)
  assert.match(src, /invalidateTranslationAudio\(row\.id\)/)
  assert.match(src, /translationSource: 'manual'/)
})

test('目标 SRT 复用统一语言轨道，缺失或 stale 整集失败', () => {
  const src = read('src/services/translate-srt.ts')
  assert.match(src, /buildEpisodeSubtitleTimeline/)
  assert.match(src, /resolveLanguageTrack/)
  assert.match(src, /subtitleLang: targetLang/)
  assert.match(src, /buildSrt\(resolved\)/)
})

test('目标语音条件回写防迟到覆盖，任务参数不存译文正文', () => {
  const src = read('src/services/translate-voice.ts')
  assert.match(src, /textHashes/)
  assert.match(src, /expectedUpdatedAt/)
  assert.match(src, /eq\(schema\.subtitleTranslations\.audioTaskId, taskId\)/)
  assert.match(src, /eq\(schema\.subtitleTranslations\.audioStatus, 'running'\)/)
  assert.match(src, /eq\(schema\.subtitleTranslations\.text, text\)/)
  assert.match(src, /recordTtsUsage/)
  assert.match(src, /voiceId, audioTaskId: taskId, audioStatus: 'running', audioError: null,\s*\}/)
  assert.doesNotMatch(src, /params: \{ translationIds, voiceId, targetLang, text:/)
})

test('U5 路由挂载在集门面之前并覆盖翻译/SRT/语音/任务端点', () => {
  const index = read('src/index.ts')
  assert.ok(index.indexOf("api.route('/episodes', episodesOverseas)") < index.indexOf("api.route('/episodes', episodes)"))
  const route = read('src/routes/episodes-overseas-translate.ts')
  for (const path of ['/translations', '/translations/retry', '/:translationId', '/:targetLang/srt', '/:targetLang/dub', '/tasks/:taskId']) {
    assert.ok(route.includes(path), path)
  }
  assert.match(read('src/routes/overseas-shared.ts'), /error_code: err\.code/)
})
