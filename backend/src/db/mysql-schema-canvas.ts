/*
 * Drama Mill — AI 短剧生成平台
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */
export const mysqlSchemaCanvasStatements: string[] = [
  `CREATE TABLE IF NOT EXISTS canvas_documents (
    id VARCHAR(36) NOT NULL PRIMARY KEY,
    user_id BIGINT NOT NULL,
    workspace_id BIGINT NULL,
    title VARCHAR(80) NOT NULL,
    schema_version SMALLINT NOT NULL DEFAULT 1,
    revision INT UNSIGNED NOT NULL DEFAULT 1,
    graph_json MEDIUMTEXT NOT NULL,
    graph_hash CHAR(64) NOT NULL,
    is_tutorial TINYINT NOT NULL DEFAULT 0,
    created_at VARCHAR(64) NOT NULL,
    updated_at VARCHAR(64) NOT NULL,
    deleted_at VARCHAR(64) NULL,
    INDEX idx_canvas_documents_owner_updated (user_id, workspace_id, deleted_at, updated_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS canvas_node_bindings (
    canvas_id VARCHAR(36) NOT NULL,
    node_id VARCHAR(64) NOT NULL,
    user_id BIGINT NOT NULL,
    workspace_id BIGINT NULL,
    client_token VARCHAR(128) NOT NULL,
    job_id VARCHAR(64) NULL,
    request_hash CHAR(64) NULL,
    input_hash CHAR(64) NOT NULL,
    submission_state VARCHAR(16) NOT NULL DEFAULT 'pending',
    error_code VARCHAR(64) NULL,
    created_at VARCHAR(64) NOT NULL,
    updated_at VARCHAR(64) NOT NULL,
    reconciled_at VARCHAR(64) NULL,
    PRIMARY KEY (canvas_id, node_id),
    UNIQUE KEY uk_canvas_binding_token (user_id, workspace_id, client_token),
    INDEX idx_canvas_binding_job (job_id),
    INDEX idx_canvas_binding_state (user_id, workspace_id, submission_state)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
]
