import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')
const source = Object.fromEntries([
  'api', 'translation', 'remake', 'polling', 'panel', 'remakePanel', 'taskList', 'shotRow',
  'translationPanel', 'merge', 'production', 'edit', 'editPanel', 'exportPanel', 'view', 'identity', 'nav', 'definitions',
].map(key => [key, read({
  api: 'app/api/overseas.ts',
  translation: 'app/composables/episode/useOverseasTranslation.ts',
  remake: 'app/composables/episode/useOverseasRemake.ts',
  polling: 'app/composables/episode/useOverseasTaskPolling.ts',
  panel: 'app/components/episode/OverseasPanel.vue',
  remakePanel: 'app/components/episode/OverseasRemakePanel.vue',
  taskList: 'app/components/episode/RemakeTaskList.vue',
  shotRow: 'app/components/episode/RemakeShotRow.vue',
  translationPanel: 'app/components/episode/OverseasTranslationPanel.vue',
  merge: 'app/composables/episode/useEpisodeExportMerge.ts',
  production: 'app/api/production.ts',
  edit: 'app/composables/episode/useEditProject.ts',
  editPanel: 'app/components/episode/EditProjectPanel.vue',
  exportPanel: 'app/views/drama/episode/panels/ExportPanel.vue',
  view: 'app/views/drama/episode.vue',
  identity: 'app/composables/episode/useEpisodeIdentity.ts',
  nav: 'app/composables/episode/useEpisodePipelineNav.ts',
  definitions: 'app/composables/episode/useEpisodePipelineDefinitions.ts',
}[key])]))

test('U5 API 覆盖总览、翻译、配音、重制、抽帧、应用与恢复', () => {
  for (const endpoint of [
    '/overview', '/translations', '/translations/retry', '/srt', '/dub', '/translations/tasks/',
    '/config', '/frames', '/remake/estimate', '/remake/generate', '/remake/tasks', '/apply', '/restore',
  ]) assert.ok(source.api.includes(endpoint), endpoint)
  assert.match(source.api, /updateTranslation[\s\S]*?expected_updated_at: string; expected_source_hash: string/)
  assert.match(source.api, /apply:[\s\S]*?expected_video_url: expectedVideoUrl/)
  assert.match(source.api, /restore:[\s\S]*?expected_video_url: expectedVideoUrl/)
})

test('翻译首次发起不带空 id，重试仅选择失败或失效行', () => {
  assert.match(source.translation, /const selected = onlyIssues \? issueRows\.value : rows\.value/)
  assert.match(source.translation, /translation_ids: onlyIssues \? ids : undefined/)
  assert.match(source.translation, /if \(!sourceReady\.value\)/)
  assert.match(source.translation, /if \(onlyIssues && !ids\.length\)/)
})

test('人工译文保存同时携带更新时间与源 hash 乐观锁', () => {
  assert.match(source.translation, /expected_updated_at: row\.updated_at/)
  assert.match(source.translation, /expected_source_hash: row\.source_hash/)
  assert.match(source.translation, /if \(isOverseasError\(err, 'TRANSLATION_STALE'\)\) await loadRows\(\)/)
})

test('目标配音只选择已完成译文，并在任务终态刷新行与总览', () => {
  assert.match(source.translation, /const ids = completedRows\.value\.map/)
  assert.match(source.translation, /voice_id: voiceId\.value, translation_ids: ids/)
  assert.match(source.translation, /if \(next\.status !== 'processing'\) \{[\s\S]*?await loadRows\(\)[\s\S]*?opts\.onChanged\?\.\(\)/)
})

test('非媒体任务使用链式轮询、页面隐藏暂停与卸载清理', () => {
  assert.match(source.polling, /timer = setTimeout\(async \(\) =>/)
  assert.match(source.polling, /if \(active && !stopped\) schedule\(\)/)
  assert.match(source.polling, /document\.hidden/)
  assert.match(source.polling, /visibilitychange/)
  assert.match(source.polling, /onBeforeUnmount\(stop\)/)
  assert.doesNotMatch(source.polling, /setInterval/)
})

test('重制生成必须回传原费用快照并显式确认', () => {
  assert.match(source.remake, /estimate\.value = await overseasAPI\.estimate/)
  assert.match(source.remake, /costConfirmed\.value = false/)
  assert.match(source.remake, /if \(!estimate\.value\)/)
  assert.match(source.remake, /if \(!costConfirmed\.value\)/)
  assert.match(source.remake, /confirmed: true, estimate: estimate\.value/)
  assert.match(source.remake, /watch\(\[config, modelKey, duration, aspectRatio, resolution\][\s\S]*?estimate\.value = null[\s\S]*?costConfirmed\.value = false/)
})

test('抽帧结果写回配置，apply/restore 使用当前视频乐观锁', () => {
  assert.match(source.remake, /frame_path: result\.frame_path/)
  assert.match(source.remake, /frame_percent: result\.frame_percent/)
  assert.match(source.remake, /overseasAPI\.restore\(epId\.value, child\.id, child\.current_video_url\)/)
  assert.match(source.remake, /overseasAPI\.apply\(epId\.value, child\.id, child\.current_video_url\)/)
  assert.match(source.remake, /opts\.onStoryboardsChanged\?\.\(\)/)
})

test('出海总览显示源字幕 readiness、七语言进度并保留子面板状态', () => {
  assert.match(source.panel, /TARGET_LANGUAGE_CODES\.map/)
  assert.match(source.panel, /sourceSubtitles\.value\.ready/)
  assert.match(source.panel, /<OverseasTranslationPanel v-show="tab === 'translation'"/)
  assert.match(source.panel, /<OverseasRemakePanel\s+v-show="tab === 'remake'"/)
  assert.match(source.panel, /@storyboards-changed="refreshStoryboards"/)
})

test('重制界面限制上一镜参考、费用确认与服务端可操作状态', () => {
  assert.match(source.remakePanel, /orderedStoryboards\.value\.slice\(0, position\)\.filter\(hasVideo\)/)
  assert.match(source.remakePanel, /!estimate \|\| !costConfirmed \|\| !selectedModel/)
  assert.match(source.taskList, /!child\.can_restore/)
  assert.match(source.taskList, /!child\.can_apply/)
  assert.match(source.taskList, /mediaUrl\(child\.source_video_url\)/)
  assert.match(source.taskList, /mediaUrl\(child\.new_video_url\)/)
  assert.match(source.shotRow, /frame_path: null/)
})

test('U3 混音仅提交非 source 语言，并保留 BGM-only 后处理', () => {
  assert.match(source.merge, /if \(mergeEffects\.dubEnabled && mergeEffects\.dubLang !== 'source'\)/)
  assert.match(source.merge, /if \(mergeEffects\.subtitleLang !== 'source'\)/)
  assert.match(source.production, /effects\.audio\.mode !== 'off' \|\| effects\.audio\.bgm_path/)
  assert.match(source.production, /else delete body\.audio\.dub_lang/)
  assert.match(source.exportPanel, /<LanguageSelect v-if="mergeEffects\.dubEnabled" v-model="mergeEffects\.dubLang" \/>/)
  assert.match(source.exportPanel, /<LanguageSelect v-if="mergeEffects\.subtitleMode !== 'none'" v-model="mergeEffects\.subtitleLang" \/>/)
})

test('U4 剪辑工程与渲染共用字幕和配音语言轨道', () => {
  assert.match(source.edit, /subtitle_lang: 'source', dub_lang: 'source'/)
  assert.match(source.edit, /await editAPI\.render\(epId\.value\)/)
  assert.match(source.editPanel, /v-model="config\.subtitle_lang"/)
  assert.match(source.editPanel, /v-model="config\.dub_lang"/)
})

test('工作台新增独立出海阶段、刷新恢复与视频完成跳转', () => {
  assert.match(source.view, /<OverseasPanel v-else-if="panel === 'overseas'" :ep-id="epId" \/>/)
  assert.match(source.identity, /\['production', 'overseas', 'export'\]/)
  assert.match(source.definitions, /id: 'overseas'/)
  assert.match(source.nav, /panel\.value = 'overseas'/)
  assert.match(source.nav, /if \(panel\.value === 'overseas'\) return 'overseas:desk'/)
})

test('U5 与双语相关新增文件均低于 300 行', () => {
  const files = [
    'app/api/overseas.ts', 'app/utils/languages.ts', 'app/utils/media-url.ts', 'app/utils/overseas-error.ts',
    'app/components/common/LocaleSwitcher.vue', 'app/components/common/LanguageSelect.vue',
    'app/components/episode/OverseasPanel.vue', 'app/components/episode/OverseasTranslationPanel.vue',
    'app/components/episode/OverseasRemakePanel.vue', 'app/components/episode/RemakeTaskList.vue',
    'app/components/episode/RemakeShotRow.vue', 'app/composables/episode/useOverseasTranslation.ts',
    'app/composables/episode/useOverseasRemake.ts', 'app/composables/episode/useOverseasTaskPolling.ts',
    'app/composables/episode/useEpisodePipelineDefinitions.ts', 'app/i18n/locales/zh.ts', 'app/i18n/locales/en.ts',
  ]
  for (const file of files) assert.ok(read(file).split('\n').length <= 300, file)
})
