import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

test('U8 defines five workspace tables with tenant-safe constraints', () => {
  const ddl = read('src/db/mysql-schema-workspaces.ts')
  for (const table of ['workspaces', 'workspace_memberships', 'workspace_invites', 'project_grants', 'media_objects']) {
    assert.match(ddl, new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\(`))
  }
  assert.match(ddl, /UNIQUE KEY uk_workspaces_personal_user \(personal_user_id\)/)
  assert.match(ddl, /UNIQUE KEY uk_workspace_membership \(workspace_id, user_id\)/)
  assert.match(ddl, /UNIQUE KEY uk_workspace_invite_token \(token_hash\)/)
  assert.match(ddl, /UNIQUE KEY uk_project_grant \(drama_id, grantee_user_id\)/)
  assert.match(ddl, /UNIQUE KEY uk_media_objects_path \(path\)/)
  assert.match(ddl, /storage_reserved_bytes BIGINT NOT NULL DEFAULT 0/)
  assert.match(ddl, /monthly_cost_reserved_cny DOUBLE NOT NULL DEFAULT 0/)
})

test('U8 workspace schema is exported and registered before startup migrations', () => {
  assert.match(read('src/db/schema.ts'), /export \* from '\.\/schema-workspaces\.js'/)
  const facade = read('src/db/mysql-schema.ts')
  assert.match(facade, /import \{ mysqlSchemaWorkspaceStatements \}/)
  assert.match(facade, /\.\.\.mysqlSchemaWorkspaceStatements,/)
  const schema = read('src/db/schema-workspaces.ts')
  assert.match(schema, /export const workspaces = mysqlTable\('workspaces'/)
  assert.match(schema, /export const mediaObjects = mysqlTable\('media_objects'/)
})

test('U8 root tables carry workspace identity while project versions invalidate signed URLs', () => {
  const content = read('src/db/schema-content.ts')
  assert.match(content, /workspaceId: int\('workspace_id'\)/)
  assert.match(content, /accessVersion: int\('access_version'\)\.notNull\(\)\.default\(1\)/)
  for (const file of ['schema-config.ts', 'schema-tasks.ts', 'schema-subjects.ts', 'schema-audio.ts', 'schema-overseas.ts', 'schema-open-api.ts']) {
    assert.match(read(`src/db/${file}`), /workspaceId: int\('workspace_id'\)/, file)
  }
})
