/*
 * U5 翻译共享纯函数：八语言词表、源字幕 hash、时间轴源身份透传。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { LANGUAGE_CODES, languageToIso6392, parseLanguageCode, parseLanguageSelection } from '../src/services/translate-types.ts'
import { hashSourceSubtitle } from '../src/services/translate-source.ts'
import { computeEpisodeTimeline } from '../src/utils/subtitle-timeline.ts'
import { OverseasError } from '../src/services/overseas-errors.ts'

test('八种语言 code 大小写归一化与未知值拒绝', () => {
  assert.deepEqual([...LANGUAGE_CODES], ['en', 'zh', 'ja', 'th', 'id', 'ko', 'ms', 'es'])
  assert.equal(parseLanguageCode(' EN '), 'en')
  assert.equal(parseLanguageCode('日本語'), null)
  assert.equal(parseLanguageSelection(null), 'source')
  assert.equal(parseLanguageSelection('source'), 'source')
  assert.equal(parseLanguageSelection('ko'), 'ko')
  assert.equal(parseLanguageSelection('fr'), null)
})

test('软字幕语言使用 ISO 639-2，缺省/source 保持中文', () => {
  assert.deepEqual(LANGUAGE_CODES.map(languageToIso6392), ['eng', 'chi', 'jpn', 'tha', 'ind', 'kor', 'msa', 'spa'])
  assert.equal(languageToIso6392('source'), 'chi')
  assert.equal(languageToIso6392(null), 'chi')
  assert.equal(languageToIso6392(undefined), 'chi')
})

test('源字幕 hash 固定字段拼接，时间字段不参与', () => {
  const source = { storyboardId: 12, seq: 3, speaker: '小雨', speakerKind: 'role', text: '你好。' }
  const expected = createHash('sha256').update('12|3|小雨|role|你好。').digest('hex')
  assert.equal(hashSourceSubtitle(source), expected)
  assert.equal(hashSourceSubtitle({ ...source, text: '你好！' }), createHash('sha256').update('12|3|小雨|role|你好！').digest('hex'))
  assert.notEqual(hashSourceSubtitle(source), hashSourceSubtitle({ ...source, seq: 4 }))
})

test('时间轴 cue 原样透传源字幕 ID、分镜与源序号', () => {
  const { cues } = computeEpisodeTimeline([{
    durationMs: 5000,
    lines: [{
      speaker: '小雨', speakerKind: 'role', text: '重复台词', shotIndex: 0,
      sourceSubtitleId: 101, storyboardId: 12, sourceSeq: 3,
    }],
  }])
  assert.equal(cues[0].sourceSubtitleId, 101)
  assert.equal(cues[0].storyboardId, 12)
  assert.equal(cues[0].sourceSeq, 3)
})

test('U5 错误码与 HTTP 冲突语义稳定', () => {
  const err = new OverseasError('TRANSLATION_STALE')
  assert.equal(err.code, 'TRANSLATION_STALE')
  assert.equal(err.status, 409)
  assert.match(err.message, /过期/)
})
