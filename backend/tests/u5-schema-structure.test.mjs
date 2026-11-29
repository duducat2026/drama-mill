import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readMigrationsSources } from './helpers/migrations-sources.mjs'
import { readMysqlSchemaSources } from './helpers/mysql-schema-sources.mjs'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

test('U5 translation table uses an independent natural-keyed model', () => {
  const schema = read('src/db/schema-overseas.ts')
  const ddl = read('src/db/mysql-schema-overseas.ts')
  for (const field of ['user_id', 'drama_id', 'episode_id', 'source_subtitle_id', 'source_hash', 'audio_status']) {
    assert.match(ddl, new RegExp(`${field} (INT|VARCHAR|TEXT)`))
  }
  assert.match(ddl, /UNIQUE KEY uk_subtitle_translation_natural \(episode_id, target_lang, source_subtitle_id\)/)
  assert.match(ddl, /INDEX idx_subtitle_translation_list \(user_id, episode_id, target_lang, status, deleted_at\)/)
  assert.doesNotMatch(ddl, /FOREIGN KEY/)
  assert.match(schema, /export const subtitleTranslations = mysqlTable\('subtitle_translations'/)
  assert.match(read('src/db/schema.ts'), /export \* from '\.\/schema-overseas\.js'/)
})

test('U5 schema is registered in startup and generated init SQL', () => {
  const facade = read('src/db/mysql-schema.ts')
  assert.match(facade, /import \{ mysqlSchemaOverseasStatements \} from '\.\/mysql-schema-overseas\.js'/)
  assert.match(facade, /\.\.\.mysqlSchemaOverseasStatements,/)
  const ddl = read('src/db/mysql-schema-overseas.ts')
  assert.match(ddl, /CREATE TABLE IF NOT EXISTS subtitle_translations/)
})

test('U5 columns and task index are migrated idempotently', () => {
  const migrations = readMigrationsSources(root)
  assert.match(migrations, /ensureColumn\(pool, 'episodes', 'remake_config_json', 'remake_config_json JSON'\)/)
  assert.match(migrations, /ensureColumn\(pool, 'style_presets', 'region', 'region VARCHAR\(32\)'\)/)
  assert.match(migrations, /ensureColumn\(pool, 'sys_task', 'episode_id', 'episode_id INT'\)/)
  assert.match(migrations, /ensureIndex\(pool, 'sys_task', 'idx_sys_task_episode_type_status', 'episode_id, type, status'\)/)
  assert.match(read('src/db/schema-content.ts'), /remakeConfigJson: json\('remake_config_json'\)/)
  assert.match(read('src/db/schema-config.ts'), /episodeId: int\('episode_id'\)/)
})

test('platform task and style DDL are split without losing tables', () => {
  const platform = read('src/db/mysql-schema-platform.ts')
  const split = read('src/db/mysql-schema-task-style.ts')
  const tasks = read('src/db/mysql-schema-tasks.ts')
  const schema = readMysqlSchemaSources(root)
  assert.match(platform, /\.\.\.mysqlSchemaTaskStyleStatements,/)
  assert.match(platform, /\.\.\.mysqlSchemaTaskStatements,/)
  assert.doesNotMatch(platform, /CREATE TABLE IF NOT EXISTS (style_presets|sys_task)/)
  assert.match(split, /CREATE TABLE IF NOT EXISTS style_presets/)
  assert.match(tasks, /CREATE TABLE IF NOT EXISTS sys_task/)
  assert.match(tasks, /episode_id INT/)
  assert.ok(platform.split('\n').length < 366, 'platform DDL facade must shrink from its baseline size')
})
