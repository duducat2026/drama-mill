/*
 * U5 翻译协议纯函数：严格 JSON 数量/ID/空文本校验与语音文本 hash。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { hashTranslationText, parseTranslationPayload } from '../src/services/translate-protocol.ts'

test('严格翻译 JSON 接受代码围栏并按源字幕 ID 返回', () => {
  const parsed = parseTranslationPayload('```json\n[{"id":11,"text":"Hello"},{"id":12,"text":"World"}]\n```', [11, 12])
  assert.deepEqual([...parsed], [[11, 'Hello'], [12, 'World']])
})

test('数量、重复 ID、未知 ID 与空译文全部拒绝', () => {
  assert.throws(() => parseTranslationPayload('[{"id":11,"text":"A"}]', [11, 12]), /数量/)
  assert.throws(() => parseTranslationPayload('[{"id":11,"text":"A"},{"id":11,"text":"B"}]', [11, 12]), /ID/)
  assert.throws(() => parseTranslationPayload('[{"id":11,"text":"A"},{"id":99,"text":"B"}]', [11, 12]), /ID/)
  assert.throws(() => parseTranslationPayload('[{"id":11,"text":" "},{"id":12,"text":"B"}]', [11, 12]), /文本/)
})

test('语音文本 hash 对任何字符变化都敏感', () => {
  assert.equal(hashTranslationText('你好'), createHash('sha256').update('你好').digest('hex'))
  assert.notEqual(hashTranslationText('你好'), hashTranslationText('你好！'))
})
