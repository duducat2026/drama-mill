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

// U3 音频纯函数单测：台词解析（四类宽容语法）+ SRT 构建/回读 + 集级时间轴排布与截断
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseDialogue, dialogueCharCount } from '../src/utils/dialogue-parser.ts'
import { buildSrt, parseSrt, fmtTime } from '../src/utils/srt.ts'
import { computeEpisodeTimeline } from '../src/utils/subtitle-timeline.ts'

test('parseDialogue 标准语法：角色名说：「台词」+ 旁白：内容', () => {
  const desc = '【镜头1】小雨撑着伞走过长街。小雨说：「这场雨下了三天。」【镜头2】旁白：城市另一头，灯还亮着。'
  const lines = parseDialogue(desc)
  assert.equal(lines.length, 2)
  assert.deepEqual(
    lines.map((l) => [l.speaker, l.speakerKind, l.text, l.shotIndex]),
    [
      ['小雨', 'role', '这场雨下了三天。', 1],
      ['旁白', 'narrator', '城市另一头，灯还亮着。', 2],
    ],
  )
})

test('parseDialogue 宽容变体：弯引号/直引号/画外音', () => {
  const lines = parseDialogue('阿福说："老爷，信到了。"\n画外音：远处传来钟声。')
  assert.equal(lines.length, 2)
  assert.equal(lines[0].text, '老爷，信到了。')
  assert.equal(lines[1].speaker, '旁白')
  assert.equal(lines[1].speakerKind, 'narrator')
})

test('parseDialogue 无台词/空输入返回空数组（调用方计 skipped）', () => {
  assert.deepEqual(parseDialogue('【镜头1】空镜，雨落屋檐。'), [])
  assert.deepEqual(parseDialogue(''), [])
  assert.deepEqual(parseDialogue(null), [])
})

test('parseDialogue 混合多行台词保持原文次序', () => {
  const lines = parseDialogue('旁白：那一夜很长。老陈说：「你走吧。」小雨说：「我不走。」')
  assert.deepEqual(lines.map((l) => l.speaker), ['旁白', '老陈', '小雨'])
})

test('dialogueCharCount 按码点计字符', () => {
  assert.equal(dialogueCharCount([{ speaker: 'a', speakerKind: 'role', text: '你好世界', shotIndex: 1 }]), 4)
})

test('fmtTime 毫秒 → HH:MM:SS,mmm，负值归零', () => {
  assert.equal(fmtTime(0), '00:00:00,000')
  assert.equal(fmtTime(3_723_456), '01:02:03,456')
  assert.equal(fmtTime(-5), '00:00:00,000')
})

test('buildSrt/parseSrt 回读一致（CRLF + BOM 防御）', () => {
  const cues = [
    { seq: 1, startMs: 0, endMs: 1500, text: '第一句' },
    { seq: 2, startMs: 1500, endMs: 3200, text: '第二句' },
  ]
  const srt = buildSrt(cues)
  assert.ok(srt.includes('\r\n'))
  const back = parseSrt('\uFEFF' + srt.replace(/\r\n/g, '\n')) // LF 化 + BOM 也要能读
  assert.equal(back.length, 2)
  assert.equal(back[1].startMs, 1500)
  assert.equal(back[1].endMs, 3200)
  assert.equal(back[0].text, '第一句')
})

test('computeEpisodeTimeline 镜起点累计 + 镜内顺序排布', () => {
  const line = (text, speaker = '甲') => ({ speaker, speakerKind: 'role', text, shotIndex: 0 })
  const { cues, warnings } = computeEpisodeTimeline([
    { durationMs: 5000, lines: [line('一'), line('二')] },
    { durationMs: 4000, lines: [{ ...line('三'), audioMs: 2000 }] },
  ])
  assert.equal(warnings.length, 0)
  assert.equal(cues.length, 3)
  assert.equal(cues[0].startMs, 0)
  assert.equal(cues[2].startMs, 5000)   // 第二镜起点 = 第一镜实测时长
  assert.equal(cues[2].endMs, 7000)     // audioMs 实测优先于字数估算
  assert.deepEqual(cues.map((c) => c.seq), [1, 2, 3])
})

test('computeEpisodeTimeline 溢出镜尾：截断不侵入下一镜并记 warn', () => {
  const long = '啊'.repeat(40) // 40 字 ÷ 4.5 字/秒 ≈ 8889ms > 3000ms 镜长
  const { cues, warnings } = computeEpisodeTimeline([
    { durationMs: 3000, lines: [{ speaker: '甲', speakerKind: 'role', text: long, shotIndex: 0 }] },
    { durationMs: 3000, lines: [] },
  ])
  assert.equal(cues.length, 1)
  assert.equal(cues[0].endMs, 3000)
  assert.equal(cues[0].truncated, true)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /截断/)
})
