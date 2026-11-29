/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

// U4 正向结构锁定：持久化、租户归属、严格素材解析、共用 snapshot 与渲染边界。
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')
const schema = read('src/db/schema-content.ts')
const ddl = read('src/db/mysql-schema-content.ts')
const migrations = read('src/db/migrations-columns.ts')
const route = read('src/routes/episodes-edit.ts')
const index = read('src/index.ts')
const assets = read('src/services/edit-assets.ts')
const project = read('src/services/edit-project.ts')
const editTypes = read('src/services/edit-types.ts')
const render = read('src/services/edit-render.ts')
const renderArgs = read('src/services/edit-render-args.ts')
const draft = read('src/services/jianying-draft.ts')

test('U4 工程列同步到 Drizzle、建表 DDL 与幂等迁移', () => {
  assert.match(schema, /editConfigJson: json\('edit_config_json'\)/)
  assert.match(ddl, /edit_config_json JSON/)
  assert.match(migrations, /ensureColumn\(pool, 'episodes', 'edit_config_json', 'edit_config_json JSON'\)/)
})

test('四个 U4 路由全部经过工作室项目授权，并保留错误状态', () => {
  assert.match(route, /app\.get\('\/:id\/edit'/)
  assert.match(route, /app\.put\('\/:id\/edit'/)
  assert.match(route, /app\.post\('\/:id\/edit\/render'/)
  assert.match(route, /app\.get\('\/:id\/edit\/jianying'/)
  assert.equal((route.match(/getEpisodeProjectForActor\(/g) || []).length, 4)
  assert.equal((route.match(/, 'view'\)/g) || []).length, 2)
  assert.equal((route.match(/, 'edit'\)/g) || []).length, 2)
  assert.doesNotMatch(route, /getEpisodeOwned\(/)
  assert.match(route, /err instanceof ProjectAccessError[\s\S]*?err\.status/)
  assert.match(route, /err instanceof EditError[\s\S]*?err\.status/)
  assert.match(index, /api\.route\('\/episodes', episodesEdit\)[\s\S]*?api\.route\('\/episodes', episodes\)/)
})

test('素材只接受当前租户 DB 相对路径，realpath 阻断软链逃逸', () => {
  assert.match(assets, /const prefix = `static\/\$\{category\}\/\$\{userId\}\/\$\{dramaId\}\/`/)
  assert.match(assets, /value\.includes\('\\\\'\)/)
  assert.match(assets, /segments\.some\(seg => !seg \|\| seg === '\.' \|\| seg === '\.\.'\)/)
  assert.match(assets, /fs\.realpathSync\(categoryDir\(category\)\)/)
  assert.match(assets, /fs\.realpathSync\(buildAssetDir\(category, userId, dramaId\)\)/)
  assert.match(assets, /contained\(tenantRoot, candidate\)/)
  assert.doesNotMatch(assets, /getAbsolutePath\(/)
})

test('GET/MP4/草稿共用 resolved snapshot；严格产物入口拒绝缺素材', () => {
  assert.match(project, /export async function resolveEditProject/)
  assert.match(project, /strictAssets = false/)
  assert.match(project, /if \(strictAssets && enabled\) throw new EditError\(400/)
  assert.match(project, /asStrictAssetError\(err, `分镜 \$\{sb\.id\} 的视频素材`\)/)
  assert.match(project, /asStrictAssetError\(err, `分镜 \$\{clip\.storyboardId\} 的配音素材`\)/)
  assert.match(project, /buildPlacement\(config, media, strictAssets\)/)
  assert.match(project, /buildLocalCues\(byStoryboard\.get\(clip\.storyboardId\)/)
  assert.match(project, /mapCueToClip\(clip, local\)/)
  assert.match(render, /resolveEditProject\(ep, drama, userId, true\)/)
})

test('U4 工程统一解析目标字幕/配音，MP4 与草稿不重复查询翻译表', () => {
  assert.match(editTypes, /subtitle_lang: editLanguageSchema\.default\('source'\)/)
  assert.match(editTypes, /dub_lang: editLanguageSchema\.default\('source'\)/)
  assert.match(project, /episodeId: schema\.subtitles\.episodeId/)
  assert.match(project, /speaker: schema\.subtitles\.speaker/)
  assert.match(project, /speakerKind: schema\.subtitles\.speakerKind/)
  assert.match(project, /await resolveLanguageTrack\(languageCues, subtitleRows/)
  assert.match(project, /subtitleLang: config\.subtitle_lang, dubLang: config\.dub_lang/)
  assert.match(project, /subtitle_lang: config\.subtitle_lang, dub_lang: config\.dub_lang/)
  assert.doesNotMatch(project, /schema\.subtitleTranslations/)
  assert.doesNotMatch(render, /schema\.subtitleTranslations/)
  assert.doesNotMatch(draft, /schema\.subtitleTranslations/)
  assert.match(render, /buildEditSoftSubtitleArgs\(workAbs, srtAbs, soft, project\.config\.subtitle_lang\)/)
  assert.match(renderArgs, /language=\$\{languageToIso6392\(subtitleLang\)\}/)
  assert.match(route, /err instanceof OverseasError[\s\S]*?error_code: err\.code/)
})

test('损坏工程可重置；保存只更新 episodes.edit_config_json', () => {
  assert.match(project, /parseStoredEditConfig/)
  assert.match(editTypes, /剪辑工程 JSON 已损坏，请重置工程/)
  assert.match(project, /const resetRequested = reset \|\| Boolean\(\(input as \{ reset\?: boolean \}\)\?\.reset\)/)
  assert.match(project, /db\.update\(schema\.episodes\)\.set\(\{ editConfigJson: withCurrent, updatedAt \}\)/)
})

test('编辑版写入既有 video_merges，并使用直接 spawn 的 FFmpeg 热路径', () => {
  assert.match(render, /db\.insert\(schema\.videoMerges\)/)
  assert.match(render, /provider: 'ffmpeg', model: 'ffmpeg-edit-v1'/)
  assert.match(render, /status: 'processing'/)
  assert.match(render, /renderEdit\(mergeId, ep, userId, project\)/)
  assert.match(render, /runFfmpeg\(/)
  assert.match(render, /runFfprobe\(/)
  assert.doesNotMatch(render, /ffmpeg\.ffprobe|\.run\(\)/)
  assert.match(renderArgs, /tpad=stop_mode=clone:stop_duration=\$\{transitionSec\}/)
  assert.match(renderArgs, /if \(clip\.transitionToNext === 'none'\)[\s\S]*?concat=n=2:v=1:a=0[\s\S]*?xfade=/)
})

test('ZIP 下载带鉴权所需的安全响应头，并在结束/异常清理临时文件', () => {
  assert.match(route, /Content-Type', 'application\/zip'/)
  assert.match(route, /Content-Disposition/)
  assert.match(route, /Cache-Control', 'no-store'/)
  assert.match(route, /X-Content-Type-Options', 'nosniff'/)
  assert.match(route, /stream\.on\('close'/)
  assert.match(route, /stream\.on\('error'/)
  assert.match(route, /cleanupJianyingZip\(tempDir\)/)
  assert.match(route, /logTaskStart\('JianyingExport'/)
  assert.match(route, /logTaskSuccess\('JianyingExport'/)
  assert.doesNotMatch(route, /logTaskStart\('JianyingExport'[\s\S]*?draftRoot/)
})
