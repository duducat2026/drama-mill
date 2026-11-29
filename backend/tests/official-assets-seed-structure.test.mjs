/*
 * U2 官方主体种子 — 结构不变量测试（S3）
 * 锁定：种子 ≥20 条、official_key 幂等 WHERE NOT EXISTS、user_id IS NULL 官方形态、
 * docker 03- 挂载、admin 路由强制官方归属、品牌词零残留。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const readRepo = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')

test('official seeds carry at least 20 subjects across three tables', () => {
  const seeds = read('src/db/mysql-schema-official-assets.ts')
  const keys = [...seeds.matchAll(/key: '([a-z0-9-]+)'/g)].map((m) => m[1])
  assert.ok(keys.length >= 20, `official seed count ${keys.length} < 20`)
  assert.equal(new Set(keys).size, keys.length, 'official_key must be unique across seeds')
  const chars = keys.filter((k) => k.startsWith('char-')).length
  const scenes = keys.filter((k) => k.startsWith('scene-')).length
  const props = keys.filter((k) => k.startsWith('prop-')).length
  assert.ok(chars >= 10 && scenes >= 6 && props >= 2, `分布失衡: ${chars}/${scenes}/${props}`)
})

test('seed inserts are idempotent by official_key with official shape (user_id NULL)', () => {
  const seeds = read('src/db/mysql-schema-official-assets.ts')
  for (const table of ['characters', 'scenes', 'props']) {
    const re = new RegExp(`INSERT INTO \\\`${table}\\\``.replace(/\$/g, '\\$'))
    assert.match(seeds, re)
  }
  const notExists = [...seeds.matchAll(/WHERE NOT EXISTS \(SELECT 1 FROM `(\w+)` WHERE `official_key` = \?\)/g)].map((m) => m[1])
  assert.deepEqual([...new Set(notExists)].sort(), ['characters', 'props', 'scenes'])
  // 官方行形态：drama_id SELECT NULL + user_id NULL；origin 参数位固定传 'official'
  assert.match(seeds, /SELECT NULL, .*NULL, \?/)
  assert.match(seeds, /'official', s\.key/)
})

test('docker ships official-assets seed mounted as initdb 03 stage', () => {
  const sql = readRepo('docker/official-assets-data.sql')
  const inserts = [...sql.matchAll(/^INSERT INTO/gm)].length
  assert.ok(inserts >= 20, `docker seed statements ${inserts} < 20`)
  assert.match(sql, /WHERE NOT EXISTS \(SELECT 1 FROM `characters` WHERE `official_key` = 'char-li-qingzhao'\)/)
  const compose = readRepo('docker-compose.yml')
  assert.match(compose, /official-assets-data\.sql:\/docker-entrypoint-initdb\.d\/03-official-assets-data\.sql:ro/)
})

test('admin official-assets routes force official ownership shape', () => {
  const admin = read('src/routes/admin/official-assets.ts')
  // 定位与列表都强制 drama_id IS NULL + user_id IS NULL + origin='official'
  assert.match(admin, /isNull\(table\.dramaId\), isNull\(table\.userId\), eq\(table\.origin, 'official'\)/)
  assert.match(admin, /origin: 'official', officialKey: key/)
  // 下架 = 软删（deleted_at），不做物理删除
  assert.doesNotMatch(admin, /db\.delete\(/)
})

test('official seed copy contains zero platform brand words', () => {
  const seeds = read('src/db/mysql-schema-official-assets.ts')
  const sql = readRepo('docker/official-assets-data.sql')
  for (const text of [seeds, sql]) {
    assert.doesNotMatch(text, /万镜|WonderClip|镜仔/i)
  }
})

test('new tables DDL registered in schema facade and executed before seeds', () => {
  const facade = read('src/db/mysql-schema.ts')
  assert.match(facade, /import \{ mysqlSchemaOfficialAssetStatements, officialAssetSeedStatements \} from '\.\/mysql-schema-official-assets\.js'/)
  assert.match(facade, /\.\.\.mysqlSchemaOfficialAssetStatements,/)
  // 种子在 runMysqlDataSeeds（迁移之后）执行，依赖 origin/official_key 列
  assert.match(facade, /for \(const seed of officialAssetSeedStatements\)/)
  const ddl = read('src/db/mysql-schema-official-assets.ts')
  assert.match(ddl, /CREATE TABLE IF NOT EXISTS asset_styles/)
  assert.match(ddl, /CREATE TABLE IF NOT EXISTS drama_asset_refs/)
  assert.match(ddl, /UNIQUE KEY uk_drama_asset \(drama_id, asset_type, asset_id\)/)
})
