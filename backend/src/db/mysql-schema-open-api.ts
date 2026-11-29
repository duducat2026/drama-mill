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

/** MySQL DDL — U7 开放 API 表。 */
export const mysqlSchemaOpenApiStatements: string[] = [
  `CREATE TABLE IF NOT EXISTS api_keys (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    workspace_id INT,
    name VARCHAR(128) NOT NULL,
    key_prefix VARCHAR(32) NOT NULL,
    key_hash VARCHAR(64) NOT NULL,
    callback_secret_ciphertext TEXT NOT NULL,
    scopes_json TEXT NOT NULL,
    rate_limit_per_minute INT NOT NULL DEFAULT 60,
    max_active_jobs INT NOT NULL DEFAULT 5,
    expires_at VARCHAR(64),
    revoked_at VARCHAR(64),
    last_used_at VARCHAR(64),
    created_at VARCHAR(64) NOT NULL,
    UNIQUE KEY uk_api_keys_key_hash (key_hash),
    INDEX idx_api_keys_user_id (user_id)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS api_key_rate_windows (
    api_key_id INT NOT NULL,
    window_start VARCHAR(64) NOT NULL,
    request_count INT NOT NULL DEFAULT 0,
    PRIMARY KEY (api_key_id, window_start)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS open_jobs (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    job_id VARCHAR(64) NOT NULL,
    user_id INT NOT NULL,
    workspace_id INT,
    api_key_id INT,
    source VARCHAR(16) NOT NULL,
    kind VARCHAR(16) NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'queued',
    client_token VARCHAR(128) NOT NULL,
    request_hash VARCHAR(64) NOT NULL,
    request_json TEXT NOT NULL,
    user_data_json TEXT,
    notify_address TEXT,
    task_id INT,
    provider VARCHAR(64),
    model TEXT,
    error_code VARCHAR(64),
    error_message TEXT,
    created_at VARCHAR(64) NOT NULL,
    updated_at VARCHAR(64) NOT NULL,
    completed_at VARCHAR(64),
    UNIQUE KEY uk_open_jobs_job_id (job_id),
    UNIQUE KEY uk_open_jobs_key_token (api_key_id, client_token),
    INDEX idx_open_jobs_user_created (user_id, created_at),
    INDEX idx_open_jobs_user_token (user_id, source, client_token),
    INDEX idx_open_jobs_key_status (api_key_id, status),
    INDEX idx_open_jobs_task_id (task_id),
    INDEX idx_open_jobs_status_updated (status, updated_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS open_outputs (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    job_id INT NOT NULL,
    output_id VARCHAR(64) NOT NULL,
    user_id INT NOT NULL,
    kind VARCHAR(16) NOT NULL,
    mime_type VARCHAR(128) NOT NULL,
    size_bytes BIGINT NOT NULL,
    sha256 VARCHAR(64) NOT NULL,
    local_path TEXT NOT NULL,
    created_at VARCHAR(64) NOT NULL,
    UNIQUE KEY uk_open_outputs_output_id (output_id),
    INDEX idx_open_outputs_job_id (job_id),
    INDEX idx_open_outputs_user_created (user_id, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS open_job_events (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    event_id VARCHAR(64) NOT NULL,
    job_id INT NOT NULL,
    event_type VARCHAR(32) NOT NULL,
    payload_json TEXT NOT NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'pending',
    attempt_count INT NOT NULL DEFAULT 0,
    next_attempt_at VARCHAR(64),
    delivered_at VARCHAR(64),
    last_error TEXT,
    created_at VARCHAR(64) NOT NULL,
    UNIQUE KEY uk_open_job_events_job_type (job_id, event_type),
    INDEX idx_open_job_events_due (status, next_attempt_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
]
