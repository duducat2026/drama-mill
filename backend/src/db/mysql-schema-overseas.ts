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

/** MySQL — U5 翻译行表；自然键唯一，软删复用同一行。 */
export const mysqlSchemaOverseasStatements: string[] = [
  `CREATE TABLE IF NOT EXISTS subtitle_translations (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    workspace_id INT,
    drama_id INT NOT NULL,
    episode_id INT NOT NULL,
    source_subtitle_id INT NOT NULL,
    source_lang VARCHAR(8) NOT NULL DEFAULT 'zh',
    target_lang VARCHAR(8) NOT NULL,
    source_text TEXT NOT NULL,
    source_hash VARCHAR(64) NOT NULL,
    text TEXT,
    status VARCHAR(16) NOT NULL DEFAULT 'pending',
    translation_source VARCHAR(16),
    error TEXT,
    voice_id VARCHAR(64),
    audio_path VARCHAR(512),
    audio_duration_ms INT,
    audio_text TEXT,
    audio_status VARCHAR(16) NOT NULL DEFAULT 'pending',
    audio_error TEXT,
    provider VARCHAR(64),
    model TEXT,
    config_id INT,
    translate_task_id INT,
    audio_task_id INT,
    created_at VARCHAR(64) NOT NULL,
    updated_at VARCHAR(64) NOT NULL,
    deleted_at VARCHAR(64),
    UNIQUE KEY uk_subtitle_translation_natural (episode_id, target_lang, source_subtitle_id),
    INDEX idx_subtitle_translation_list (user_id, episode_id, target_lang, status, deleted_at),
    INDEX idx_subtitle_translation_translate_task (episode_id, translate_task_id),
    INDEX idx_subtitle_translation_audio_task (episode_id, audio_task_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
]
