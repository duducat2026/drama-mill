// episode 工作台刷新分层改造的结构锁定：
// 分镜列表轻投影后，选中/生视频前按需补齐全量行；操作后按影响面局部刷新，不再整包重拉。
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

test('storyboardAPI.get fetches single full row; useEpisodeData ensures full row on demand', () => {
  const api = read('app/api/drama.ts')
  assert.match(api, /get: \(id: number\) => api\.get\(`\/storyboards\/\$\{id\}`\)/)

  const data = read('app/composables/episode/useEpisodeData.ts')
  // 轻行标记：video_prompt === undefined 才补拉；force 用于提示词回写后强制重拉
  assert.match(data, /async function ensureSbFull\(sb: any, force = false\)/)
  assert.match(data, /if \(!force && sb\.video_prompt !== undefined\) return/)
  // 原地合并进 sbs 对应行（保引用，selectedSb 同步生效）
  assert.match(data, /Object\.assign\(row \|\| sb, full\)/)
  // 选中分镜触发补齐（编辑器/ShotTagPicker 依赖大字段）
  assert.match(data, /watch\(\(\) => selectedSb\.value\?\.id/)
  // 重拉列表后选中行变回轻行（id 未变 watch 不触发），两处显式补齐
  const ensureCalls = data.match(/void ensureSbFull\(selectedSb\.value\)/g) || []
  assert.ok(ensureCalls.length >= 2, 'refresh 与 refreshStoryboardsOnly 都须补齐选中行')
  // 剧本正文局部刷新 + 导出
  assert.match(data, /async function refreshEpisodeBody\(\)/)
  assert.match(data, /episode\.value = await episodeAPI\.get\(ep\.id\)/)
  assert.match(data, /ensureSbFull, refreshEpisodeBody/)
})

test('video tasks: genVid ensures full row first; polling/submit refresh storyboards only', () => {
  const src = read('app/composables/episode/useEpisodeVideoTasks.ts')
  // resolveVideoPromptRefs 依赖 video_prompt，提交前必须补齐
  assert.match(src, /async function genVid\(sb\) \{\n[^\n]*\n  await ensureSbFull\(sb\)/)
  // 提交成功/完成/失败三处都不再整包重拉
  assert.doesNotMatch(src, /await refresh\(\)/)
  const calls = src.match(/await refreshStoryboardsOnly\(\)/g) || []
  assert.ok(calls.length >= 4, '提交/完成/失败/进行中同步都走局部分镜刷新')
})

test('video prompts: batch/single finish refresh storyboards + force-refetch selected row', () => {
  const src = read('app/composables/episode/useEpisodeVideoPrompts.ts')
  assert.doesNotMatch(src, /await refresh\(\)/)
  // 提示词回写编辑器：选中行强制重拉（轻行标记可能已失效）
  const forceCalls = src.match(/await ensureSbFull\(selectedSb\.value, true\)/g) || []
  assert.equal(forceCalls.length, 2, '批量完成与单镜生成后都须强制补齐选中行')
  // 「仅缺失」勾选：轻行用派生标记，已补齐全行用文本本体
  assert.match(src, /sb\.video_prompt === undefined/)
  assert.match(src, /!sb\.has_video_prompt/)
})

test('asset ops/images/detail refresh assets only; script panel refreshes episode body only', () => {
  for (const f of ['useEpisodeAssetOps.ts', 'useEpisodeAssetImages.ts', 'useEpisodeAssetDetail.ts']) {
    const src = read(`app/composables/episode/${f}`)
    assert.doesNotMatch(src, /await refresh\(\)/, `${f} 不应再整包重拉`)
    assert.match(src, /await refreshAssets\(\)/, `${f} 须走资产局部刷新`)
  }
  const script = read('app/composables/episode/useEpisodeScriptPanel.ts')
  assert.doesNotMatch(script, /await refresh\(\)/)
  assert.match(script, /await refreshEpisodeBody\(\)/)
})

test('full refresh preserved for first load / episode switch / extract / split / gen tasks', () => {
  assert.match(read('app/composables/episode/useEpisodeLifecycle.ts'), /await refresh\(\)/)
  assert.match(read('app/composables/episode/useEpisodeData.ts'), /refresh\(\)\.then\(\(\) => \{ syncExtractStatus\(\); restorePendingImageTasks\(\) \}\)/)
  assert.match(read('app/composables/episode/useEpisodeExtract.ts'), /await refresh\(\)/)
  assert.match(read('app/composables/episode/useEpisodeStoryboardSplit.ts'), /await refresh\(\)/)
  assert.match(read('app/composables/episode/useEpisodeGenTasks.ts'), /Promise\.all\(\[loadGenTasks\(\), refresh\(\)\]\)/)
})

test('overseas remake tab lazily fills full rows; ProjectCard stagger capped', () => {
  const overseas = read('app/components/episode/OverseasPanel.vue')
  // 翻拍面板逐行展示 video_prompt，切入时按需补齐（幂等）
  assert.match(overseas, /if \(v === 'remake'\) storyboards\.value\.forEach\(sb => wb\.ensureSbFull\?\.\(sb\)\)/)

  const card = read('app/components/ProjectCard.vue')
  assert.match(card, /Math\.min\(index, 8\) \* 0\.04/)
  assert.doesNotMatch(card, /animationDelay: `\$\{index \* 0\.04\}s`/)
})