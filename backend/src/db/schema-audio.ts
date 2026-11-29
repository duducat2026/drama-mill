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
 * Drizzle schema — U3 音频链路：subtitles 配音字幕行（台词粒度）、
 * voices 音色登记（预设/AI 生成/上传三来源统一表，user_id NULL = 官方预设）。
 * 命名与旧遗留（ai_voices/tts_audio_url 等）保持互斥，见 legacy-audio-cleanliness 守卫。
 */
import { mysqlTable, text, int, varchar, uniqueIndex, index } from 'drizzle-orm/mysql-core'

export const subtitles = mysqlTable('subtitles', {
  id: int('id').primaryKey().autoincrement(),
  dramaId: int('drama_id').notNull(),
  episodeId: int('episode_id').notNull(),
  storyboardId: int('storyboard_id').notNull(),
  seq: int('seq').notNull().default(0),               // 集内行序（SRT 序号同源）
  speaker: varchar('speaker', { length: 120 }),       // 角色名 / 「旁白」
  speakerKind: varchar('speaker_kind', { length: 8 }).notNull().default('role'), // role|narrator
  characterId: int('character_id'),                   // 台词角色行（旁白为 NULL）
  text: text('text').notNull(),
  audioPath: varchar('audio_path', { length: 255 }),  // 相对 static 存储路径
  durationMs: int('duration_ms'),                     // ffprobe 实测
  startMs: int('start_ms'),
  endMs: int('end_ms'),
  ttsTaskId: int('tts_task_id'),
  status: varchar('status', { length: 16 }).notNull().default('pending'), // pending|completed|failed
  error: text('error'),
  userId: int('user_id'),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
  updatedAt: varchar('updated_at', { length: 64 }).notNull(),
  deletedAt: varchar('deleted_at', { length: 64 }),
}, (t) => [
  index('idx_subtitles_episode').on(t.episodeId, t.status),
  index('idx_subtitles_sb').on(t.storyboardId, t.seq),
])

export const voices = mysqlTable('voices', {
  id: int('id').primaryKey().autoincrement(),
  key: varchar('key', { length: 64 }).notNull(),      // characters.voice_id / dramas.narrator_voice_id 存此
  name: varchar('name', { length: 120 }).notNull(),
  kind: varchar('kind', { length: 8 }).notNull().default('preset'), // preset|ai|upload
  provider: varchar('provider', { length: 32 }),      // 厂商（预设/AI 样本合成来源）
  voiceRef: varchar('voice_ref', { length: 120 }),    // 厂商音色 ID（如 Cherry/alloy）
  description: text('description'),                   // AI 生成的音色描述（小传输入）
  samplePath: varchar('sample_path', { length: 255 }),// 试听样音相对路径
  origin: varchar('origin', { length: 16 }).notNull().default('created'), // official|created
  userId: int('user_id'),                             // NULL = 官方预设
  workspaceId: int('workspace_id'),
  createdAt: varchar('created_at', { length: 64 }).notNull(),
  updatedAt: varchar('updated_at', { length: 64 }).notNull(),
  deletedAt: varchar('deleted_at', { length: 64 }),
}, (t) => [
  uniqueIndex('uk_voices_key').on(t.key),
  index('idx_voices_owner').on(t.userId, t.kind, t.deletedAt),
])
