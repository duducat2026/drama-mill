// 生成产物多租户归属 — 结构测试（源码断言，沿用现有约定）
// 背景：编排/批量入口提交图片/视频任务时缺 userId，落盘退回 0/{drama}，
// 且启动回填把 NULL 一律划给种子账号，导致用户空间看不到自己生成的文件。
import { readMigrationsSources } from './helpers/migrations-sources.mjs'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

test('asset-images：请求与编排透传操作者，后台缺省回退项目 owner', () => {
  const src = read('src/services/asset-images.ts')
  assert.match(src, /userId\?: number/)
  assert.match(src, /workspaceId\?: number/)
  assert.match(src, /async function dramaOwnerId\(dramaId: number \| null \| undefined\)/)
  assert.equal((src.match(/const userId = opts\.userId \?\? await dramaOwnerId\(dramaId\)/g) || []).length, 3)
  assert.match(src, /resolveWorkspaceAttribution\(\{ dramaId, userId, workspaceId \}\)/)
  for (const route of ['characters', 'scenes', 'props']) {
    assert.equal((read(`src/routes/${route}.ts`).match(/userId: actor\.user\.id/g) || []).length, 2)
  }
  const steps = read('src/services/production-steps.ts')
  assert.equal((steps.match(/batchGenerate(?:Character|Scene|Prop)Images\([^\n]+, \{ userId, workspaceId \}\)/g) || []).length, 3)
  assert.match(steps, /submitEpisodeVideoBatch\(ep\.id, dramaId, userId, workspaceId\)/)
  assert.match(read('src/services/director-executor.ts'), /queueCharacterTurnaround\([^\n]+userId: actor\.user\.id/)
})

test('episode-videos：分镜视频批量提交优先使用实际操作者', () => {
  const src = read('src/services/episode-videos.ts')
  assert.match(src, /submitEpisodeVideoBatch\(\s*episodeId: number, dramaId: number, userId\?: number, workspaceId\?: number\s*\)/)
  assert.match(src, /userId: userId \?\? drama\?\.userId \?\? undefined/)
  assert.match(src, /workspaceId: workspaceId \?\? drama\?\.workspaceId \?\? undefined/)
})

test('production：启动、续跑与批次编排固定实际操作者', () => {
  const runner = read('src/services/production-runner.ts')
  assert.match(runner, /user_id: userId \?\? null/)
  assert.match(runner, /const userId = run\.user_id \?\? drama\?\.userId \?\? undefined/)
  assert.match(runner, /startProduction\(dramaId, undefined, userId\)/)
  const route = read('src/routes/production.ts')
  assert.match(route, /startProduction\(dramaId, fromEpisodeNumber, c\.get\('user'\)\.id\)/)
  assert.match(route, /resumeProduction\(dramaId, c\.get\('user'\)\.id\)/)
  const loop = read('src/services/production-batch-loop.ts')
  assert.match(loop, /const loopOperators = new Map<number, number>\(\)/)
  assert.match(loop, /userId: operatorUserId \?\? batch\.userId/)
  assert.match(loop, /startProduction\(dramaId, undefined, userId\)/)
  assert.match(read('src/routes/production-batch.ts'), /startBatch\(found\.id, c\.get\('user'\)\.id\)/)
  assert.match(read('src/routes/production-batch.ts'), /produceBatch\(found\.id, c\.get\('user'\)\.id\)/)
  assert.match(read('src/routes/novels-production.ts'), /startBatch\(batchId, user\.id\)/)
})

test('migrations：归属回填先按剧集所有者，再兜底种子账号（防跨租户错归）', () => {
  const src = readMigrationsSources(root)
  // 有 drama_id 的行按剧集所有者回填
  assert.match(src, /JOIN dramas d ON t\.drama_id = d\.id/)
  assert.match(src, /SET t\.user_id = d\.user_id/)
  assert.match(src, /WHERE t\.user_id IS NULL AND d\.user_id IS NOT NULL/)
  // 按剧集回填必须排在种子账号兜底之前（先精确归属，再兜底无关联历史数据）
  const joinIdx = src.indexOf('JOIN dramas d ON t.drama_id = d.id')
  const fallbackIdx = src.indexOf("WHERE user_id IS NULL`, [owner.id]")
  assert.ok(joinIdx > -1 && fallbackIdx > -1 && joinIdx < fallbackIdx, '按剧集回填必须先于种子账号兜底')
})
