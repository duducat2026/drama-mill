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

/** MySQL DDL — U8 工作室层五张新表。 */
export const mysqlSchemaWorkspaceStatements: string[] = [
  `CREATE TABLE IF NOT EXISTS workspaces (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    type VARCHAR(16) NOT NULL DEFAULT 'team',
    name VARCHAR(128) NOT NULL,
    owner_user_id INT NOT NULL,
    personal_user_id INT,
    status VARCHAR(16) NOT NULL DEFAULT 'active',
    storage_quota_bytes BIGINT,
    storage_reserved_bytes BIGINT NOT NULL DEFAULT 0,
    monthly_cost_budget_cny DOUBLE,
    monthly_cost_reserved_cny DOUBLE NOT NULL DEFAULT 0,
    created_at VARCHAR(64) NOT NULL,
    updated_at VARCHAR(64) NOT NULL,
    deleted_at VARCHAR(64),
    UNIQUE KEY uk_workspaces_personal_user (personal_user_id),
    INDEX idx_workspaces_owner_status (owner_user_id, status)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS workspace_memberships (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    workspace_id INT NOT NULL,
    user_id INT NOT NULL,
    role VARCHAR(16) NOT NULL DEFAULT 'member',
    status VARCHAR(16) NOT NULL DEFAULT 'active',
    version INT NOT NULL DEFAULT 1,
    invited_by INT,
    created_at VARCHAR(64) NOT NULL,
    updated_at VARCHAR(64) NOT NULL,
    UNIQUE KEY uk_workspace_membership (workspace_id, user_id),
    INDEX idx_workspace_membership_user (user_id, status)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS workspace_invites (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    workspace_id INT NOT NULL,
    inviter_user_id INT NOT NULL,
    email VARCHAR(255),
    username VARCHAR(64),
    role VARCHAR(16) NOT NULL DEFAULT 'member',
    token_hash VARCHAR(64) NOT NULL,
    expires_at VARCHAR(64) NOT NULL,
    accepted_at VARCHAR(64),
    revoked_at VARCHAR(64),
    created_at VARCHAR(64) NOT NULL,
    UNIQUE KEY uk_workspace_invite_token (token_hash),
    INDEX idx_workspace_invite_workspace (workspace_id, revoked_at, expires_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS project_grants (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    workspace_id INT NOT NULL,
    drama_id INT NOT NULL,
    grantee_user_id INT NOT NULL,
    can_view TINYINT(1) NOT NULL DEFAULT 1,
    can_edit TINYINT(1) NOT NULL DEFAULT 0,
    can_manage TINYINT(1) NOT NULL DEFAULT 0,
    granted_by INT NOT NULL,
    created_at VARCHAR(64) NOT NULL,
    updated_at VARCHAR(64) NOT NULL,
    revoked_at VARCHAR(64),
    UNIQUE KEY uk_project_grant (drama_id, grantee_user_id),
    INDEX idx_project_grant_workspace_user (workspace_id, grantee_user_id, revoked_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS media_objects (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    workspace_id INT NOT NULL,
    user_id INT,
    drama_id INT,
    episode_id INT,
    path VARCHAR(512) NOT NULL,
    mime_type VARCHAR(128) NOT NULL,
    size_bytes BIGINT NOT NULL,
    sha256 VARCHAR(64) NOT NULL,
    created_at VARCHAR(64) NOT NULL,
    deleted_at VARCHAR(64),
    UNIQUE KEY uk_media_objects_path (path),
    INDEX idx_media_objects_workspace (workspace_id, deleted_at),
    INDEX idx_media_objects_project (drama_id, episode_id, deleted_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
]
