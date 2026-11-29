/*
 * U2 三层主体资产库 — 前端结构不变量测试（S3）
 * 锁定：API 门面端点形状、面板/抽屉文案表（S1 §6 逐字）、引入不复制提示、
 * Mention 调用层跨层合并、admin 入口与 prod 面板挂载、零品牌词。
 */
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

const api = read('app/api/subject.ts')
const panel = read('app/views/drama/episode/panels/AssetLibraryPanel.vue')
const drawer = read('app/views/drama/episode/panels/SubjectDrawer.vue')
const prod = read('app/views/drama/episode/panels/ProdAssets.vue')
const editor = read('app/composables/episode/useEpisodeStoryboardEditor.ts')
const adminPage = read('app/pages/admin/official-assets.vue')
const adminLayout = read('app/layouts/admin.vue')

test('subject API facade covers the U2 endpoints under /assets', () => {
  assert.match(api, /api\.get<\{ items: SubjectItem\[\]; total: number \}>\(`\/assets\/library/)
  assert.match(api, /api\.post<\{ id: number \}>\('\/assets\/subjects', \{ type, asset_id: assetId \}/)
  assert.match(api, /api\.post<\{ ref_id: number; duplicated: boolean \}>\('\/assets\/import'/)
  assert.match(api, /\/assets\/\$\{type\}\/\$\{id\}\/styles/)
  assert.match(api, /\/assets\/\$\{type\}\/\$\{id\}\/versions/)
  assert.match(api, /api\.del\(`\/assets\/\$\{type\}\/\$\{id\}\/purge`\)/)
  // 门面经 useApi 汇总导出
  const facade = read('app/composables/useApi.ts')
  assert.match(facade, /export \* from '~\/api\/subject'/)
})

test('library panel mounts the three scopes with the locked copy table', () => {
  assert.match(panel, /value: 'subject', label: '我的主体'/)
  assert.match(panel, /value: 'official', label: '官方主体'/)
  assert.match(panel, /value: 'project', label: '项目资产'/)
  // S1 §6 文案表逐字
  assert.match(panel, /还没有主体，从项目里「存为主体」，或直接挑一个官方主体开始创作/)
  assert.match(panel, /平台精选角色与场景，引入项目即可使用，形象跨剧一致/)
  assert.match(panel, /存为主体（后续作品可复用此形象）/)
  assert.match(panel, /引入本项目（不复制，仅引用）/)
  assert.match(panel, /已删除主体保留 30 天，可恢复或彻底删除/)
  assert.match(panel, /搜索名称、描述、提示词，角色\/场景\/道具一起找/)
  // 引用动作走 subjectAPI.importTo（不复制文件由后端保证）
  assert.match(panel, /subjectAPI\.importTo\(props\.dramaId, it\.assetType, it\.id\)/)
})

test('panel is mounted on the episode asset tab and refreshes after import', () => {
  assert.match(prod, /<AssetLibraryPanel :drama-id="dramaId" @imported="onSubjectImported" \/>/)
  assert.match(prod, /function onSubjectImported\(\) \{\n  refreshAssets\(\)\n  loadCrossSubjects\(\)/)
})

test('subject drawer renders the five-step flow, four turnaround frames and disabled voice', () => {
  assert.match(drawer, /角色五件套：名称 → 主视图 → 三视图 → 造型 → 小传（音色即将上线）/)
  assert.match(drawer, /\{ key: 'front', label: '正' \}/)
  assert.match(drawer, /\{ key: 'closeup', label: '特写' \}/)
  assert.match(drawer, /button class="btn btn-sm" disabled title="即将上线">音色即将上线/)
  // 版本设为当前 / 造型设为当前走既有端点门面
  assert.match(drawer, /subjectAPI\.applyVersion\(props\.item\.assetType, props\.item\.id, v\.task_id\)/)
  assert.match(drawer, /subjectAPI\.applyStyle\(props\.item\.assetType, props\.item\.id, s\.id\)/)
})

test('mention options merge cross-layer subjects at the call site', () => {
  assert.match(editor, /subjectAPI\.library\(\{ scope: 'all', type: 'all', pageSize: 30 \}\)/)
  // 项目行不重复进候选（项目资产已由既有三组覆盖）
  assert.match(editor, /filter\(\(i: any\) => i\.layer !== 'project'\)/)
  assert.match(editor, /group: i\.layer === 'official' \? '官方主体' : '我的主体'/)
  // source_asset_id 随选项透传（生成侧引用注入锚点）
  assert.match(editor, /source_asset_id: i\.id/)
})

test('admin official-assets page and nav entry are wired', () => {
  assert.match(adminPage, /definePageMeta\(\{ layout: 'admin' \}\)/)
  assert.match(adminPage, /officialAPI\.create\(dlg\.asset_type, body\)/)
  // 空串不提交：官方种子描述/提示词不被编辑弹窗误清空
  assert.match(adminPage, /if \(dlg\.description\.trim\(\)\) body\.description/)
  assert.match(adminLayout, /path: '\/admin\/official-assets', label: '官方主体'/)
})

test('U2 frontend files contain zero platform brand words', () => {
  for (const text of [api, panel, drawer, prod, editor, adminPage, adminLayout]) {
    assert.doesNotMatch(text, /万镜|WonderClip|镜仔/i)
  }
})
