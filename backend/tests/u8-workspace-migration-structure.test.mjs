import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

test('U8 column migration is nullable-first and indexed by workspace', () => {
  const migration = read('src/db/migrations-workspaces.ts')
  assert.match(migration, /ensureColumn\(pool, 'dramas', 'workspace_id', 'workspace_id INT'\)/)
  assert.match(migration, /ensureColumn\(pool, 'dramas', 'access_version', 'access_version INT NOT NULL DEFAULT 1'\)/)
  assert.match(migration, /idx_sys_task_workspace_status/)
  assert.match(migration, /idx_usage_records_workspace_created/)
  assert.match(migration, /idx_audit_logs_workspace_created/)
  assert.doesNotMatch(migration, /ALTER TABLE.*MODIFY COLUMN.*workspace_id.*NOT NULL/)
})

test('U8 creates one personal workspace after user seeding and backfills deterministically', () => {
  const entry = read('src/db/migrations.ts')
  assert.ok(entry.indexOf('await runSeedStage(pool)') < entry.indexOf('await runWorkspaceMigration(pool)'))
  const backfill = read('src/db/migrations-workspace-backfill.ts')
  assert.match(backfill, /INSERT INTO workspaces/)
  assert.match(backfill, /personal_user_id = \?/)
  assert.match(backfill, /INSERT INTO workspace_memberships/)
  assert.match(backfill, /role = 'owner'/)
  assert.match(backfill, /JOIN dramas d ON t\.drama_id = d\.id/)
  assert.match(backfill, /JOIN workspaces w ON w\.personal_user_id = u\.id/)
  assert.match(backfill, /AND t\.origin <> 'official'/)
  assert.doesNotMatch(backfill, /username = 'test'|user_id = 0/)
})

test('U8 media backfill is repeatable and quarantines unknown owners', () => {
  const media = read('src/db/migrations-workspace-media.ts')
  assert.match(media, /u8\.media_scan\.v1/)
  assert.match(media, /u8\.media_quarantine\.v1/)
  assert.match(media, /INSERT IGNORE INTO media_objects/)
  assert.match(media, /quarantine\.push/)
  assert.match(media, /createHash\('sha256'\)/)
  const migration = read('src/db/migrations-workspaces.ts')
  assert.match(migration, /validateWorkspaceMigration/)
  assert.match(migration, /cross_workspace_grants/)
  assert.match(migration, /process\.env\.WORKSPACES_ENABLED \|\| ''/)
  assert.match(migration, /true\|yes\|on/)
})
