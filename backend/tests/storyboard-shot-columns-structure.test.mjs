import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

// U6 storyboards 五列三面同步：drizzle schema / MySQL 建表 DDL / 幂等迁移必须同时存在
const root = new URL('../src/db/', import.meta.url)
const read = (p) => readFileSync(new URL(p, root), 'utf8')
const schemaContent = read('schema-content.ts')
const mysqlSchema = read('mysql-schema-content.ts')
const migrations = read('migrations-columns.ts')
const putRoute = readFileSync(new URL('../src/routes/storyboards.ts', import.meta.url), 'utf8')

const COLUMNS = ['composition', 'lighting', 'negative_prompt', 'prompt_extend', 'extended_prompt']

test('drizzle schema declares five shot-param fields', () => {
  for (const camel of ['composition', 'lighting', 'negativePrompt', 'promptExtend', 'extendedPrompt']) {
    assert.match(schemaContent, new RegExp(`${camel}:`), `schema-content 缺 ${camel}`)
  }
  assert.match(schemaContent, /import \{[^}]*tinyint[^}]*\} from 'drizzle-orm\/mysql-core'/)
})

test('mysql CREATE TABLE for storyboards carries five columns', () => {
  const ddl = mysqlSchema.slice(mysqlSchema.indexOf('CREATE TABLE IF NOT EXISTS storyboards'))
  for (const col of COLUMNS) assert.ok(ddl.includes(`${col}`), `建表 DDL 缺 ${col}`)
  assert.match(ddl, /prompt_extend TINYINT NOT NULL DEFAULT 0/)
})

test('idempotent migration 1.99 ensures all five columns', () => {
  assert.match(migrations, /1\.99\) U6 镜头参数结构化/)
  for (const col of COLUMNS) {
    assert.ok(
      migrations.includes(`ensureColumn(pool, 'storyboards', '${col}'`),
      `迁移缺 ensureColumn ${col}`,
    )
  }
})

test('PUT fieldMap whitelists the five snake keys', () => {
  for (const snake of COLUMNS) assert.ok(putRoute.includes(`${snake}:`), `PUT 白名单缺 ${snake}`)
})
