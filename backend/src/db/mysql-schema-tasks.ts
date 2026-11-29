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

/** MySQL DDL — 生成任务与用量明细（从平台 DDL 抽出）。 */
export const mysqlSchemaTaskStatements: string[] = [
  `CREATE TABLE IF NOT EXISTS sys_task (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    type VARCHAR(16) NOT NULL,
    storyboard_id INT,
    drama_id INT,
    episode_id INT,
    scene_id INT,
    character_id INT,
    prop_id INT,
    provider VARCHAR(64),
    prompt TEXT,
    model TEXT,
    params TEXT,
    task_id TEXT,
    result_url TEXT,
    local_path TEXT,
    status VARCHAR(64) DEFAULT 'processing',
    error_msg TEXT,
    retry_count INT NOT NULL DEFAULT 0,
    user_id INT,
    workspace_id INT,
    source VARCHAR(16),
    open_job_id BIGINT,
    created_at VARCHAR(64) NOT NULL,
    updated_at VARCHAR(64) NOT NULL,
    completed_at VARCHAR(64),
    INDEX idx_sys_task_type_created (type, created_at),
    INDEX idx_sys_task_drama_id (drama_id),
    INDEX idx_sys_task_episode_type_status (episode_id, type, status),
    INDEX idx_sys_task_storyboard_id (storyboard_id),
    INDEX idx_sys_task_scene_id (scene_id),
    INDEX idx_sys_task_character_id (character_id),
    INDEX idx_sys_task_prop_id (prop_id),
    INDEX idx_sys_task_user_id (user_id),
    INDEX idx_sys_task_open_job_id (open_job_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS usage_records (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT,
    workspace_id INT,
    drama_id INT,
    episode_id INT,
    config_id INT,
    service_type VARCHAR(16) NOT NULL,
    provider VARCHAR(64),
    model VARCHAR(128),
    input_tokens INT,
    output_tokens INT,
    image_count INT,
    video_seconds DOUBLE,
    char_count INT,
    cost DOUBLE DEFAULT 0,
    price_missing TINYINT(1) DEFAULT 0,
    detail TEXT,
    open_job_id BIGINT,
    api_key_id INT,
    created_at VARCHAR(64) NOT NULL,
    INDEX idx_usage_records_user_id (user_id),
    INDEX idx_usage_records_drama_id (drama_id),
    INDEX idx_usage_records_episode_id (episode_id),
    INDEX idx_usage_records_created_at (created_at),
    INDEX idx_usage_records_open_job_id (open_job_id),
    INDEX idx_usage_records_api_key_created (api_key_id, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
]
