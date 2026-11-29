/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/**
 * Drizzle schema — U5 出海套件：源字幕 × 目标语言的独立翻译行。
 */
import { index, int, mysqlTable, text, uniqueIndex, varchar } from 'drizzle-orm/mysql-core'

export const subtitleTranslations = mysqlTable('subtitle_translations', {
  id: int('id').primaryKey().autoincrement(),
  userId: int('user_id').notNull(),
  workspaceId: int('workspace_id'),
  dramaId: int('drama_id').notNull(),
  episodeId: int('episode_id').notNull(),
  sourceSubtitleId: int('source_subtitle_id').notNull(),
  sourceLang: varchar('source_lang', { length: 8 }).notNull().default('zh'),
  targetLang: varchar('target_lang', { length: 8 }).notNull(),
  sourceText: text('source_text').notNull(),
  sourceHash: varchar('source_hash', { length: 64 }).notNull(),
  text: text('text'),
  status: varchar('status', { length: 16 }).notNull().default('pending'),
  translationSource: varchar('translation_source', { length: 16 }),
  error: text('error'),
  voiceId: varchar('voice_id', { length: 64 }),
  audioPath: varchar('audio_path', { length: 512 }),
  audioDurationMs: int('audio_duration_ms'),
  audioText: text('audio_text'),
  audioStatus: varchar('audio_status', { length: 16 }).notNull().default('pending'),
  audioError: text('audio_error'),
  provider: varchar('provider', { length: 64 }),
  model: text('model'),
  configId: int('config_id'),
  translateTaskId: int('translate_task_id'),
  audioTaskId: int('audio_task_id'),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
  updatedAt: varchar('updated_at', { length: 64 }).notNull(),
  deletedAt: varchar('deleted_at', { length: 64 }),
}, (t) => [
  uniqueIndex('uk_subtitle_translation_natural').on(t.episodeId, t.targetLang, t.sourceSubtitleId),
  index('idx_subtitle_translation_list').on(t.userId, t.episodeId, t.targetLang, t.status, t.deletedAt),
  index('idx_subtitle_translation_translate_task').on(t.episodeId, t.translateTaskId),
  index('idx_subtitle_translation_audio_task').on(t.episodeId, t.audioTaskId),
])
