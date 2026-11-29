/**
 * U4 轻量剪辑台前端结构锁定：工程 API、序列控件、保存后渲染/导出、鉴权 ZIP 下载。
 */
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readUseApiSources } from './helpers/use-api-sources.mjs'

const root = new URL('../app/', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')
const api = read('api/edit.ts')
const useApi = readUseApiSources(new URL('..', import.meta.url))
const editor = read('composables/episode/useEditProject.ts')
const panel = read('components/episode/EditProjectPanel.vue')
const row = read('components/episode/EditClipRow.vue')
const exportPanel = read('views/drama/episode/panels/ExportPanel.vue')
const css = read('assets/styles/episode/edit.css')

test('editAPI 覆盖读取、保存、重置、渲染与草稿导出', () => {
  assert.match(api, /get: \(epId: number\) => api\.get\(`\/episodes\/\$\{epId\}\/edit`\)/)
  assert.match(api, /save: \(epId: number, config: any\) => api\.put\(`\/episodes\/\$\{epId\}\/edit`, config\)/)
  assert.match(api, /reset: \(epId: number\) => api\.put\(`\/episodes\/\$\{epId\}\/edit`, \{ reset: true \}\)/)
  assert.match(api, /render: \(epId: number\) => api\.post\(`\/episodes\/\$\{epId\}\/edit\/render`, \{\}\)/)
  assert.match(api, /export async function downloadJianyingDraft/)
  assert.match(useApi, /export \* from '~\/api\/edit'/)
})

test('ZIP 通过 fetch 携带 Authorization，并解析服务端安全文件名', () => {
  assert.match(api, /fetch\(`\$\{BASE\}\/episodes\/\$\{epId\}\/edit\/jianying\?\$\{query\}`, \{/)
  assert.match(api, /headers: authHeaders\(\)/)
  assert.doesNotMatch(panel, /<a[^>]+jianying/)
  assert.match(api, /disposition\.match\([^\n]*UTF-8''/)
  assert.match(api, /URL\.createObjectURL\(blob\)/)
  assert.match(api, /URL\.revokeObjectURL\(url\)/)
})

test('剪辑台挂载到导出面板，并展示工程、序列、告警与渲染状态', () => {
  assert.match(exportPanel, /import EditProjectPanel from '~\/components\/episode\/EditProjectPanel\.vue'/)
  assert.match(exportPanel, /<EditProjectPanel v-if="epId" :ep-id="epId" \/>/)
  assert.match(panel, /v-model="config\.name"/)
  assert.match(panel, /保存工程/)
  assert.match(panel, /生成编辑版 MP4/)
  assert.match(panel, /v-model="config\.subtitle_enabled"/)
  assert.match(panel, /v-model="config\.dub_enabled"/)
  assert.match(panel, /v-for="segment in timelineSegments"/)
  assert.match(panel, /v-for="warning in warnings"/)
  assert.match(panel, /renderStatus\.status === 'failed'/)
  assert.match(panel, /confirmReset/)
})

test('单镜行支持排序、禁用、trim、离散变速、音量包络、淡入淡出与转场', () => {
  assert.match(row, /@click="\$emit\('move', clip\.storyboard_id, -1\)"/)
  assert.match(row, /@click="\$emit\('move', clip\.storyboard_id, 1\)"/)
  assert.match(row, /key: 'enabled'/)
  assert.match(row, /emitNumber\('trim_in_ms'/)
  assert.match(row, /emitNumber\('trim_out_ms'/)
  assert.match(row, /const speeds = \[0\.5, 0\.75, 1, 1\.25, 1\.5, 2\]/)
  assert.match(row, /key: 'volume'/)
  assert.match(row, /key: 'volume_end'/)
  assert.match(row, /emitNumber\('fade_in_ms'/)
  assert.match(row, /emitNumber\('fade_out_ms'/)
  assert.match(row, /updateTransition\(\$event\.target\.value\)/)
  assert.match(row, /<option value="dissolve">叠化<\/option>/)
  assert.match(row, /NO SIGNAL/)
})

test('渲染与草稿导出前静默保存脏工程，轮询可清理且完成后刷新成片', () => {
  assert.match(editor, /if \(dirty\.value\) await persist\(false\)/)
  assert.equal((editor.match(/if \(dirty\.value\) await persist\(false\)/g) || []).length, 2)
  assert.match(editor, /editAPI\.render\(epId\.value\)/)
  assert.match(editor, /mergeAPI\.status\(epId\.value\)/)
  assert.match(editor, /await onRendered\?\.\(\)/)
  assert.match(editor, /stopPolling\(\)/)
  assert.match(editor, /onUnmounted\(stopPolling\)/)
  assert.doesNotMatch(editor, /setInterval/)
  assert.match(editor, /downloadJianyingDraft\(epId\.value/)
})

test('脏工程在切集、离开页面或刷新前确认，并在卸载时移除监听', () => {
  assert.match(editor, /!!savedSnapshot\.value && JSON\.stringify\(config\.value\) !== savedSnapshot\.value/)
  assert.match(editor, /onBeforeRouteLeave\(confirmLeaveEdit\)/)
  assert.match(editor, /onBeforeRouteUpdate\(confirmLeaveEdit\)/)
  assert.match(editor, /if \(to\.path === from\.path\) return true/)
  assert.match(editor, /return !dirty\.value \|\| window\.confirm\('剪辑工程尚未保存/)
  assert.match(editor, /if \(!dirty\.value && !saving\.value\) return/)
  assert.match(editor, /event\.preventDefault\(\)/)
  assert.match(editor, /event\.returnValue = ''/)
  assert.match(editor, /window\.addEventListener\('beforeunload', warnBeforeUnload\)/)
  assert.match(editor, /window\.removeEventListener\('beforeunload', warnBeforeUnload\)/)
})

test('实时预览与数组排序共用当前配置，缺素材镜头不参与时长', () => {
  assert.match(editor, /if \(!clip\.enabled\) return total/)
  assert.match(editor, /if \(!sb\?\.ready\) return total/)
  assert.match(editor, /Math\.max\(0, out - clip\.trim_in_ms\) \/ clip\.speed/)
  assert.match(editor, /clips\.splice\(from, 1\)/)
  assert.match(editor, /clips\.splice\(to, 0, clip\)/)
  assert.match(panel, /editor\.storyboards\.value\.find/)
})

test('工业示波器视觉具备响应式与可访问焦点状态', () => {
  assert.match(css, /--u4-signal: #d5f56b/)
  assert.match(css, /repeating-linear-gradient/)
  assert.match(css, /@media \(max-width: 760px\)/)
  assert.match(css, /prefers-reduced-motion/)
  assert.match(css, /focus-visible/)
  assert.doesNotMatch(css, /linear-gradient\([^)]*purple/i)
})
