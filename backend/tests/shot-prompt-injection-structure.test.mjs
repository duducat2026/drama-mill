import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

// U6 镜头参数注入链：generateVideo 预处理 → shot-prompt 拼装规则 → 透传 → dashscope 原生消费
const root = new URL('../src/', import.meta.url)
const read = (p) => readFileSync(new URL(p, root), 'utf8')

const genGen = read('services/generation-generate.ts')
const shotPrompt = read('services/shot-prompt.ts')
const generation = read('services/generation.ts')
const dashVideo = read('services/adapters/dashscope-video.ts')

test('generateVideo runs shot-param injection before enqueue', () => {
  assert.match(genGen, /import \{ composeShotPrompt \} from '\.\/shot-prompt\.js'/)
  assert.match(genGen, /params\.storyboardId && params\.applyShotTags !== false/)
  // 注入必须发生在 createTask('video' 之前（成品 prompt 随任务落库保证重试幂等）
  const injectIdx = genGen.indexOf('composeShotPrompt(sbRow')
  const createIdx = genGen.indexOf("createTask('video'")
  assert.ok(injectIdx > -1 && createIdx > injectIdx, '注入必须在入队之前')
})

test('shot-prompt assembly order: extended > caller prompt > video_prompt > description, then tags, then negative suffix', () => {
  assert.match(shotPrompt, /extended \|\| basePrompt\.trim\(\) \|\| sb\.videoPrompt \|\| sb\.description/)
  // 调用方成品（已含 @图片N 索引解析）不得被 DB 原文覆盖
  assert.match(genGen, /composeShotPrompt\(sbRow, config\.provider, \{ storyboardId: sbRow\.id, userId: params\.userId, workspaceId \}, params\.prompt \|\| ''\)/)
  assert.match(shotPrompt, /prompt = `\$\{prompt\} \$\{tagClause\}`/)
  assert.match(shotPrompt, /prompt = `\$\{prompt\} 避免：\$\{negative\}。`/)
  // 单点分流：仅非原生 provider 拼后缀，原生走独立字段（防双注入）
  assert.match(shotPrompt, /NEGATIVE_NATIVE_PROVIDERS\.includes\(\(provider \|\| ''\)\.toLowerCase\(\)\)/)
  // 旧分镜短路：三要素全空返回 null 不改 params
  assert.match(shotPrompt, /if \(!tagClause && !negative && !extended\) return null/)
})

test('extend product persists once and never re-burns on retry', () => {
  assert.match(shotPrompt, /if \(!sb\.promptExtend\) return ''/)
  assert.match(shotPrompt, /if \(\(sb\.extendedPrompt \|\| ''\)\.trim\(\)\) return sb\.extendedPrompt!\.trim\(\)/)
  assert.ok(shotPrompt.includes(".set({ extendedPrompt: text, updatedAt: now() })"), '扩写产物需回写库')
  // 扩写失败不阻断生成
  assert.match(shotPrompt, /prompt-extend-failed/)
})

test('negativePrompt passes through request builder', () => {
  assert.match(generation, /negativePrompt: params\.negativePrompt \|\| undefined/)
})

test('dashscope consumes native negative_prompt in all three variants', () => {
  const hits = dashVideo.match(/if \(record\.negativePrompt\) input\.negative_prompt = record\.negativePrompt/g) || []
  assert.equal(hits.length, 3, 'wan2.x / wan3 / happyhorse 三个变体都要接')
})
