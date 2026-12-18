// 项目详情页分页与 tab 懒加载改造的结构锁定：
// 首屏只拉 summary + 当前 tab 第 1 页；素材库首次进入才发请求；变更后局部刷新不整树重拉。
import { readDetailSources } from './helpers/detail-sources.mjs'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

test('assets tab lazy-loads: first entry fetches page 1 of three kinds, no refetch on switch back', () => {
  const page = readDetailSources(root)

  // tab 切换入口触发懒加载；已加载则直接返回（force 仅用于变更后重拉）
  assert.match(page, /function switchToAssets/)
  assert.match(page, /assets\.ensureAssetsLoaded\(\)/)
  assert.match(page, /if \(assetsLoaded\.value && !force\) return/)
  // 首次进入并行拉三类第 1 页，每页 24
  assert.match(page, /Promise\.all\(\[loadAssetType\('character', 1\), loadAssetType\('scene', 1\), loadAssetType\('prop', 1\)\]\)/)
  assert.match(page, /ASSET_PAGE_SIZE = 24/)
  // 未加载时徽标用 summary counts，不触发素材请求
  assert.match(page, /drama\.value\?\.counts/)
})

test('shell load() refreshes header + current tab only, never the whole project tree', () => {
  const shell = read('app/views/drama/detail.vue')

  // 首屏 summary + 当前 tab 分页；不再整树重拉（真身模式 get 不带 summary 的调用必须消失）
  assert.match(shell, /dramaAPI\.get\(dramaId, \{ summary: true \}\)/)
  assert.doesNotMatch(shell, /dramaAPI\.get\(dramaId\)\s*\)/)
  assert.match(shell, /async function refreshCurrentTab/)
  assert.match(shell, /assets\.ensureAssetsLoaded\(true\)/)
  assert.match(shell, /eps\.loadEpisodes\(\)/)
  // header/tab 计数改读 counts；素材生图首集 id 走 first_episode_id
  assert.match(shell, /drama\.counts\?\.characters/)
  assert.match(shell, /drama\.counts\?\.scenes/)
  assert.match(shell, /drama\.counts\?\.episodes/)
  const page = readDetailSources(root)
  assert.match(page, /first_episode_id/)
  // 编辑保存 / 上传图片后只刷新对应类型当前页
  assert.match(page, /await loadAssetType\(t\.kindKey\)/)
  assert.match(page, /await loadAssetType\(m\.kindKey\)/)
  // 生图轮询回写合并进当前分页 items（按 id 匹配），不依赖 drama 全量数组
  assert.match(page, /assetsByType\[type\]\.items\.find/)
})

test('episode list renders paginated items with capped stagger and pager', () => {
  const page = readDetailSources(root)

  assert.match(page, /EP_PAGE_SIZE = 24/)
  assert.match(page, /v-for="\(ep, i\) in epItems"/)
  // 淡入延迟封顶：不再随集数线性增长
  assert.match(page, /Math\.min\(i, 8\) \* 0\.05/)
  assert.doesNotMatch(page, /animationDelay: `\$\{i \* 0\.05\}s`/)
  // pager：上一页/下一页 + 页码信息；添加卡与空态用分页 total
  assert.match(page, /v-if="epPagination\.total_pages > 1" class="list-pager"/)
  assert.match(page, /gotoEpPage\(epPage - 1\)/)
  assert.match(page, /gotoEpPage\(epPage \+ 1\)/)
  assert.match(page, /!epPagination\.total && !epLoading/)
  assert.match(page, /\(epPagination\.total \|\| 0\) \+ 1/)
  // 删除末页唯一一集后页码越界回退，不留空白列表
  assert.match(page, /res\.pagination\.page > res\.pagination\.total_pages/)
  assert.match(page, /return loadEpisodes\(res\.pagination\.total_pages\)/)
})

test('asset groups paginate per kind with independent pagers', () => {
  const page = readDetailSources(root)

  // 分区计数用分页 total（非当前页条数）；每分区独立 pager
  assert.match(page, /\{\{ g\.total \}\}/)
  assert.match(page, /v-if="g\.total_pages > 1" class="list-pager"/)
  assert.match(page, /gotoAssetPage\(g\.kindKey, g\.page - 1\)/)
  assert.match(page, /gotoAssetPage\(g\.kindKey, g\.page \+ 1\)/)
  // 空态守卫：懒加载期间不闪「还没有任何素材」
  assert.match(page, /assetsLoaded && !assetLoading && !materials\.length/)
  // 翻页边界收敛
  assert.match(page, /if \(p < 1 \|\| p > st\.total_pages\) return/)
})

test('production matrix windows to 12 episodes with expand toggle and current-episode inclusion', () => {
  const page = readDetailSources(root)

  assert.match(page, /const PROD_WINDOW = 12/)
  assert.match(page, /v-for="ep in visibleProdEpisodes"/)
  assert.doesNotMatch(page, /v-for="ep in production\.episodes"/)
  // running 时当前集不在窗口内则自动纳入
  assert.match(page, /status === 'running' && curId && !win\.some/)
  // 展开/收起按钮
  assert.match(page, /prodExpanded = !prodExpanded/)
  assert.match(page, /展开全部 \$\{production\.episodes\.length\} 集/)
})

test('api layer exposes detail pagination endpoints returning { items, pagination }', () => {
  const api = read('app/api/drama.ts')
  assert.match(api, /\/dramas\/\$\{id\}\/episodes/)
  assert.match(api, /new URLSearchParams\(\{ type \}\)/)
  assert.match(api, /\/dramas\/\$\{id\}\/assets\?\$\{query\.toString\(\)\}/)
  assert.match(api, /type: 'character' \| 'scene' \| 'prop'/)
})