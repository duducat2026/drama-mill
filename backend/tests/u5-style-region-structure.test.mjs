import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

const EXPECTED = {
  korean_revenge: 'east_asia',
  southeast_idol: 'southeast_asia',
  latin_cinema: 'latin_america',
  western_urban: 'north_america',
  japanese_school: 'east_asia',
  american_retro: 'north_america',
  european_realism: 'europe',
  wasteland: 'global',
}

test('U5 ships exactly eight unique overseas style seeds with regions', () => {
  const source = read('src/db/mysql-schema-seeds-overseas.ts')
  const pairs = [...source.matchAll(/value: '([a-z_]+)', region: '([a-z_]+)'/g)]
  assert.equal(pairs.length, 8)
  assert.deepEqual(Object.fromEntries(pairs.map((m) => [m[1], m[2]])), EXPECTED)
  assert.match(read('src/db/mysql-schema-seeds.ts'), /\.\.\.overseasStylePresetSeeds,/)
})

test('style seed SQL remains tenant-safe and carries region', () => {
  const source = read('src/db/mysql-schema-seeds.ts')
  assert.match(source, /`region`, `sort_order`/)
  assert.match(source, /SELECT \?, \?, \?, \?, \?, \?, 1, NULL/)
  assert.match(source, /WHERE NOT EXISTS \(SELECT 1 FROM `style_presets` WHERE `value` = \? AND `user_id` IS NULL\)/)
  assert.match(source, /s\.region \?\? null/)
})

test('style preset CRUD validates and filters region', () => {
  const route = read('src/routes/stylePresets.ts')
  assert.match(route, /REGION_VALUES/)
  assert.match(route, /query\('region'\)/)
  assert.match(route, /\.filter\(r => !region \|\| r\.region === region\)/)
  assert.match(route, /if \(body\.region != null/)
  assert.match(route, /updates\.region = body\.region/)
  assert.match(route, /region: typeof body\.region === 'string' \? body\.region : null/)
})
