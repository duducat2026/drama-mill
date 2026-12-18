import { readDramasRouteSources } from './helpers/dramas-route-sources.mjs'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

test('detail lists paginate in SQL: LIMIT/OFFSET + COUNT pushdown + page_size cap', () => {
  const lists = read('src/routes/dramas-detail-lists.ts')

  // 两个分页端点 + 与 /:id 一致的鉴权
  assert.match(lists, /app\.get\('\/:id\/episodes'/)
  assert.match(lists, /app\.get\('\/:id\/assets'/)
  const authCalls = lists.match(/getProjectForActor\(projectActor\(c\), id, 'view'\)/g) || []
  assert.ok(authCalls.length >= 2, '两个端点都必须走项目鉴权')

  // 分页下推：COUNT(*) 统计总数 + LIMIT/OFFSET 取页
  assert.match(lists, /COUNT\(\*\)/)
  assert.match(lists, /\.limit\(pageSize\)/)
  assert.match(lists, /\.offset\(\(page - 1\) \* pageSize\)/)
  // page_size 默认 24、上限 100；page 收敛 >=1
  assert.match(lists, /Math\.min\(100, Math\.max\(1, Number\(c\.req\.query\('page_size'\) \|\| 24\)/)
  assert.match(lists, /Math\.max\(1, Number\(c\.req\.query\('page'\) \|\| 1\)/)
  // 响应与 /dramas 列表同款分页结构
  assert.match(lists, /total_pages: Math\.ceil\(total \/ pageSize\)/)
  assert.match(lists, /pagination: paginationOf\(page, pageSize, Number\(total\)\)/)

  // 集列表：软删过滤 + 按集号排序 + 布尔轻标记（不下发剧本/视频大字段）
  assert.match(lists, /isNull\(schema\.episodes\.deletedAt\)/)
  assert.match(lists, /\.orderBy\(schema\.episodes\.episodeNumber\)/)
  assert.match(lists, /has_script: !!e\.hasScript/)
  assert.match(lists, /has_video: !!e\.hasVideo/)
  assert.doesNotMatch(lists, /scriptContent: schema\.episodes\.scriptContent/)

  // 素材按类单表查询；type 非法 400
  assert.match(lists, /ASSET_TYPES\.includes\(type\)/)
  assert.match(lists, /badRequest\(c, 'type 必须是 character \/ scene \/ prop'\)/)
  assert.match(lists, /from\(schema\.characters\)\.where\(eq\(schema\.characters\.dramaId, dramaId\)\)/)
  assert.match(lists, /from\(schema\.scenes\)\.where\(eq\(schema\.scenes\.dramaId, dramaId\)\)/)
  assert.match(lists, /from\(schema\.props\)\.where\(eq\(schema\.props\.dramaId, dramaId\)\)/)
})

test('detail sub-router mounts before /:id wildcard', () => {
  const dramas = read('src/routes/dramas.ts')
  const mount = dramas.indexOf("app.route('/', dramasDetailLists)")
  const wildcard = dramas.indexOf("app.get('/:id'")
  assert.ok(mount > -1 && wildcard > -1 && mount < wildcard, '分页子路由必须先于 /:id 通配注册')
})

test('summary=1 slimmed to counts + first_episode_id, no full asset arrays', () => {
  const route = readDramasRouteSources(root)
  // 只取 summary 分支切片（到真身模式的全行 select 为止）
  const start = route.indexOf("c.req.query('summary') === '1'")
  const end = route.indexOf('const eps = await db.select().from(schema.episodes)')
  assert.ok(start > -1 && end > start, 'summary 分支与真身分支必须都存在')
  const summary = route.slice(start, end)

  // counts 聚合 + 首集 id + 集轻数组保留（episode 工作台依赖 episodes.find 定位当前集）
  assert.match(summary, /counts:\s*\{/)
  assert.match(summary, /episodes: eps\.length/)
  assert.match(summary, /first_episode_id: eps\[0\]\?\.id \?\? null/)
  assert.match(summary, /episodes: eps\.map/)
  assert.match(summary, /has_script: !!e\.hasScript/)
  // 三类资产改为 COUNT，不再全量下发（旧版裁列数组查询必须消失）
  assert.match(summary, /COUNT\(\*\)/)
  assert.doesNotMatch(summary, /toSnakeCaseArray/)
  assert.doesNotMatch(summary, /stripAssetHeavy/)
  assert.doesNotMatch(summary, /imageUrl: schema\./)
})