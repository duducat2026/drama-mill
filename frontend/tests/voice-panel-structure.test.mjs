/**
 * U3 音频链路前端正向结构锁定（与 legacy-audio-voice-cleanliness.test.mjs 配对）：
 * voiceAPI/dubAPI 端点封装、useApi 门面、DubPanel/VoiceBindingRow 组件、
 * merge 面板效果透传（配音/字幕/BGM）与三来源音色入口。
 */
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readUseApiSources } from './helpers/use-api-sources.mjs'

const root = new URL('../app/', import.meta.url)
const read = (p) => readFileSync(new URL(p, root), 'utf8')

const voiceApi = read('api/voice.ts')
const dubApi = read('api/dub.ts')
const useApi = readUseApiSources(new URL('..', import.meta.url))
const dubPanel = read('components/episode/DubPanel.vue')
const bindingRow = read('components/episode/VoiceBindingRow.vue')
const exportMerge = read('composables/episode/useEpisodeExportMerge.ts')
const exportPanel = read('views/drama/episode/panels/ExportPanel.vue')
const characterGrid = read('views/drama/episode/panels/AssetCharacterGrid.vue')
const production = read('api/production.ts')

test('voiceAPI covers the three voice sources and binding endpoints', () => {
  assert.match(voiceApi, /export const voiceAPI/)
  assert.match(voiceApi, /list: \(\) => api\.get<VoiceGroups>\('\/voices'\)/)
  assert.match(voiceApi, /generateAi: \(input: \{ name\?: string; character_id\?: number; brief\?: string \}\)/)
  assert.match(voiceApi, /bind: \(characterId: number, voiceKey: string \| null\)/)
  assert.match(voiceApi, /setNarrator: \(dramaId: number, voiceKey: string\)/)
  // 上传走 multipart 直传（api 核心封装不支持 FormData）
  assert.match(voiceApi, /fetch\(`\$\{BASE\}\/voices\/upload`, \{ method: 'POST', body: fd, headers: authHeaders\(\) \}\)/)
})

test('dubAPI wraps episode dub / storyboard dub / srt / clear', () => {
  assert.match(dubApi, /export const dubAPI/)
  assert.match(dubApi, /start: \(epId: number\) => api\.post<\{ started: boolean; job: DubJob \}>\(`\/episodes\/\$\{epId\}\/dub`\)/)
  assert.match(dubApi, /progress: \(epId: number\) => api\.get<DubProgress>\(`\/episodes\/\$\{epId\}\/dub`\)/)
  assert.match(dubApi, /`\/episodes\/\$\{epId\}\/dub\/storyboard\/\$\{sbId\}`/)
  assert.match(dubApi, /srt: \(epId: number\) => api\.get<\{ srt: string; path: string; warnings: string\[\] \}>\(`\/episodes\/\$\{epId\}\/srt`\)/)
  assert.match(dubApi, /clear: \(epId: number\) => api\.del<\{ removed: number \}>\(`\/episodes\/\$\{epId\}\/dub`\)/)
  // 后端 GET /:id/dub 实际返回形状是 {job, subtitles}
  assert.match(dubApi, /subtitles\?: Array<\{/)
})

test('useApi facade re-exports voice and dub clients', () => {
  assert.match(useApi, /export \* from '~\/api\/voice'/)
  assert.match(useApi, /export \* from '~\/api\/dub'/)
})

test('DubPanel runs whole-episode dub with chained polling and per-shot re-dub', () => {
  assert.match(dubPanel, /dubAPI\.start\(props\.epId\)/)
  assert.match(dubPanel, /dubAPI\.progress\(props\.epId\)/)
  assert.match(dubPanel, /dubAPI\.dubStoryboard\(props\.epId, sbId\)/)
  assert.match(dubPanel, /dubAPI\.srt\(props\.epId\)/)
  assert.match(dubPanel, /dubAPI\.clear\(props\.epId\)/)
  // 链式轮询（完成一次再排 3s）+ 卸载清理，不残留 setInterval
  assert.match(dubPanel, /pollTimer = setTimeout\(async \(\) => \{[\s\S]*?if \(running\.value\) schedulePoll\(\)/)
  assert.match(dubPanel, /onBeforeUnmount\(stopPolling\)/)
  assert.doesNotMatch(dubPanel, /setInterval/)
  // SRT 下载后刷新（后端导出会回写 start_ms/end_ms 时间轴）
  assert.match(dubPanel, /a\.download = `episode-\$\{props\.epId\}\.srt`/)
  // 预估行：字符量汇总 + 入账为准口径
  assert.match(dubPanel, /成功合成 \{\{ doneChars \}\} 字（计费以用量记录为准）/)
})

test('VoiceBindingRow exposes the three voice sources and bind flow', () => {
  assert.match(bindingRow, /optgroup label="官方预设"/)
  assert.match(bindingRow, /optgroup label="我的音色"/)
  assert.match(bindingRow, /voiceAPI\.upload\(pickedFile\.value/)
  assert.match(bindingRow, /voiceAPI\.generateAi\(\{/)
  assert.match(bindingRow, /voiceAPI\.bind\(props\.character\.id, key\)/)
  // 三来源文案（AI 生成 / 用户上传 kind 标签）
  assert.match(bindingRow, /'AI 生成' : kind === 'upload' \? '用户上传'/)
})

test('merge flow passes dub/subtitle/bgm effects through to backend', () => {
  assert.match(exportMerge, /const mergeEffects = reactive\(\{/)
  assert.match(exportMerge, /dubEnabled: false,/)
  assert.match(exportMerge, /subtitleMode: 'none'/)
  assert.match(exportMerge, /await mergeAPI\.merge\(epId\.value, storyboardIds, Object\.keys\(effects\)\.length \? effects : undefined\)/)
  // BGM 只收平台素材库相对路径（与后端 parseEffects 同款前置校验）
  assert.match(exportMerge, /!bgmPath\.startsWith\('static\/'\)/)
  // mergeAPI.merge 三参签名：全 off 不进 body；仅 BGM 时仍保留 audio
  assert.match(production, /if \(effects\?\.audio && \(effects\.audio\.mode !== 'off' \|\| effects\.audio\.bgm_path\)\) \{\s*body\.audio = \{ \.\.\.effects\.audio \}/)
  assert.match(production, /if \(effects\?\.subtitle && effects\.subtitle !== 'none'\) \{\s*body\.subtitle = effects\.subtitle/)
  assert.match(production, /if \(effects\.audio\.dub_lang && effects\.audio\.dub_lang !== 'source'\) body\.dub_lang = effects\.audio\.dub_lang/)
})

test('episode workbench mounts dub panel and per-character binding rows', () => {
  assert.match(exportPanel, /import DubPanel from '~\/components\/episode\/DubPanel\.vue'/)
  assert.match(exportPanel, /<DubPanel v-if="epId" :ep-id="epId" \/>/)
  assert.match(exportPanel, /v-model="mergeEffects\.dubEnabled"/)
  assert.match(exportPanel, /<option value="hard">硬字幕（烧入画面）<\/option>/)
  assert.match(exportPanel, /<option value="soft">软字幕（独立轨可开关）<\/option>/)
  assert.match(characterGrid, /import VoiceBindingRow from '~\/components\/episode\/VoiceBindingRow\.vue'/)
  assert.match(characterGrid, /<VoiceBindingRow :character="c" \/>/)
})
