import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

// U6 双端镜头标签一致性：backend/frontend 的 SHOT_TAG_GROUPS 数组字面量必须逐字相同
const backendSrc = readFileSync(new URL('../src/utils/shot-tags.ts', import.meta.url), 'utf8')
const frontendSrc = readFileSync(new URL('../../frontend/app/utils/shot-tags.ts', import.meta.url), 'utf8')

function extractGroups(src) {
  const start = src.indexOf('export const SHOT_TAG_GROUPS')
  assert.ok(start > -1, 'SHOT_TAG_GROUPS 定义缺失')
  const open = src.indexOf('[', start)
  // 匹配到分组数组的闭合 ]（下一个顶格 "]" 行）
  const close = src.indexOf('\n]', open)
  assert.ok(close > -1, 'SHOT_TAG_GROUPS 数组闭合缺失')
  return src.slice(open, close + 1)
}

test('backend and frontend SHOT_TAG_GROUPS literals are identical', () => {
  assert.equal(extractGroups(backendSrc), extractGroups(frontendSrc), '双端镜头标签枚举漂移：请同步修改两端')
})

test('six groups with contract keys exist', () => {
  const groups = extractGroups(backendSrc)
  for (const key of ['shotType', 'angle', 'movement', 'composition', 'lighting', 'atmosphere']) {
    assert.ok(groups.includes(`key: '${key}'`), `缺少分组 ${key}`)
  }
})

test('negative native providers locked to dashscope', () => {
  assert.match(backendSrc, /export const NEGATIVE_NATIVE_PROVIDERS = \['dashscope'\]/)
})
