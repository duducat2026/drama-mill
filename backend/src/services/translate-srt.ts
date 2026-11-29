/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 目标语言 SRT：复用源时间轴，只替换 text，缺译文/stale 整集拒绝。 */
import fs from 'fs'
import path from 'path'
import { v4 as uuid } from 'uuid'
import { categoryDir } from '../utils/storage.js'
import { buildSrt } from '../utils/srt.js'
import { resolveLanguageTrack } from './language-track.js'
import { buildEpisodeSubtitleTimeline } from './subtitle-service.js'
import type { TranslationScope } from './translate-crud.js'
import type { LanguageCode } from './translate-types.js'
import { registerMediaFile } from './media-registry.js'
import { ensureWorkspaceCapacityFor } from './workspace-quota.js'

export async function exportTranslationSrt(scope: TranslationScope, targetLang: LanguageCode) {
  const { cues, warnings, subs } = await buildEpisodeSubtitleTimeline(scope.episodeId)
  const resolved = await resolveLanguageTrack(cues, subs, {
    episodeId: scope.episodeId,
    dramaId: scope.dramaId,
    userId: scope.userId,
    sourceLang: 'zh',
    subtitleLang: targetLang,
    dubLang: 'source',
  })
  const srt = buildSrt(resolved)
  await ensureWorkspaceCapacityFor(scope, Buffer.byteLength(srt, 'utf8'))
  const dir = categoryDir('temp')
  fs.mkdirSync(dir, { recursive: true })
  const filename = `episode-${scope.episodeId}-${targetLang}-${uuid().slice(0, 8)}.srt`
  const relativePath = `static/temp/${filename}`
  fs.writeFileSync(path.join(dir, filename), srt, 'utf8')
  await registerMediaFile(relativePath, {
    userId: scope.userId, dramaId: scope.dramaId, episodeId: scope.episodeId,
  })
  return { srt, filename, path: relativePath, warnings }
}
