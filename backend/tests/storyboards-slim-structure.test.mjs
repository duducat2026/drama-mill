// 分镜列表轻投影 + 单分镜全量端点的结构锁定：
// 列表不再下发提示词/合成图/参考图等 10 个大 TEXT 字段；编辑器选中时经 GET /storyboards/:id 按需拉全行。
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

// 只取分镜列表端点切片（到流水线状态端点注释为止），避免误伤其他端点的全行 select
function storyboardsListEndpoint() {
  const src = read('src/routes/episodes-pipeline.ts')
  const start = src.indexOf("app.get('/:episode_id/storyboards'")
  const end = src.indexOf('// GET /episodes/:id/pipeline-status')
  assert.ok(start > -1 && end > start, '分镜列表端点必须存在')
  return src.slice(start, end)
}

test('storyboard list uses slim projection: 10 heavy TEXT columns excluded', () => {
  const ep = storyboardsListEndpoint()

  // 显式投影取代全列 select
  assert.doesNotMatch(ep, /db\.select\(\)\.from\(schema\.storyboards\)/)
  assert.match(ep, /db\.select\(\{/)

  // 10 个大字段不得作为投影列下发（sql CASE 里引用 videoPrompt 做派生标记除外）
  for (const col of ['imagePrompt', 'videoPrompt', 'bgmPrompt', 'soundEffect', 'composedImage', 'firstFrameImage', 'lastFrameImage', 'referenceImages', 'negativePrompt', 'extendedPrompt']) {
    assert.doesNotMatch(ep, new RegExp(`${col}: sb\\.${col}`), `${col} 不应出现在列表投影`)
  }

  // 列表卡片/编辑器轻字段保留
  for (const col of ['id', 'episodeId', 'sceneId', 'storyboardNumber', 'title', 'description', 'duration', 'status', 'videoUrl', 'composedVideoUrl', 'subtitleUrl', 'videoModel', 'composition', 'lighting', 'promptExtend', 'location', 'time', 'shotType', 'angle', 'movement', 'result', 'atmosphere', 'createdAt', 'updatedAt']) {
    assert.match(ep, new RegExp(`${col}: sb\\.${col}`), `${col} 必须保留在轻投影`)
  }
})

test('storyboard list keeps derived fields and adds has_video_prompt flag', () => {
  const ep = storyboardsListEndpoint()

  // 派生字段逻辑不动
  assert.match(ep, /video_size: localFileSize\(row\.videoUrl \|\| row\.composedVideoUrl\)/)
  assert.match(ep, /character_ids: charIdsByStoryboard\.get\(row\.id\) \|\| \[\]/)
  assert.match(ep, /prop_ids: propIdsByStoryboard\.get\(row\.id\) \|\| \[\]/)
  assert.match(ep, /video_attempt_count: videoAttemptCount\.get\(row\.id\) \|\| 0/)

  // 「仅缺失」勾选依赖的派生轻标记：SQL CASE 判定，不下发提示词本体
  assert.match(ep, /CASE WHEN \$\{sb\.videoPrompt\} IS NOT NULL AND \$\{sb\.videoPrompt\} <> ''/)
  assert.match(ep, /has_video_prompt: !!row\.hasVideoPrompt/)
})

test('GET /storyboards/:id returns full row with view auth and video_size', () => {
  const src = read('src/routes/storyboards.ts')

  assert.match(src, /app\.get\('\/:id'/)
  // 与 PUT/DELETE 同款鉴权链路（存在性 + 项目视图权限）
  assert.match(src, /getStoryboardForActor\(projectActor\(c\), id, 'view'\)/)
  // 全行下发（含 video_prompt/negative_prompt/extended_prompt 等大字段）+ snake 转换
  assert.match(src, /db\.select\(\)\.from\(schema\.storyboards\)\.where\(eq\(schema\.storyboards\.id, id\)\)/)
  assert.match(src, /\.\.\.toSnakeCase\(row\)/)
  // 与列表同口径的视频文件大小派生
  assert.match(src, /import \{ localFileSize \} from '\.\.\/utils\/storage\.js'/)
  assert.match(src, /video_size: localFileSize\(row\.videoUrl \|\| row\.composedVideoUrl\)/)
})