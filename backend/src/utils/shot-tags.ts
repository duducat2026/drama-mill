/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

/**
 * 镜头语言标签常量与拼装（U6）— 六组枚举的中文标签 + 注入短语映射。
 * 词表为影视行业通用术语（借鉴登记 B-001）；en 短语用于提示词英文化链路。
 * 与前端 frontend/app/utils/shot-tags.ts 的 SHOT_TAG_GROUPS 字面量必须一致，
 * 由 tests/shot-tags-consistency-structure.test.mjs 逐字锁定，改一端必改另一端。
 */

export interface ShotTagOption { v: string; en: string }
export interface ShotTagGroup { key: string; label: string; column: string; options: ShotTagOption[] }

// 与前端逐字一致的中立数据（勿加后端专属字段）
export const SHOT_TAG_GROUPS: ShotTagGroup[] = [
  { key: 'shotType', label: '景别', column: 'shot_type', options: [
    { v: '大远景', en: 'extreme long shot' }, { v: '远景', en: 'long shot' },
    { v: '全景', en: 'full shot' }, { v: '中景', en: 'medium shot' },
    { v: '近景', en: 'medium close-up' }, { v: '特写', en: 'close-up' },
    { v: '大特写', en: 'extreme close-up' },
  ] },
  { key: 'angle', label: '视角', column: 'angle', options: [
    { v: '平视', en: 'eye-level shot' }, { v: '俯拍', en: 'high-angle shot' },
    { v: '仰拍', en: 'low-angle shot' }, { v: '顶拍', en: 'overhead shot' },
    { v: '过肩', en: 'over-the-shoulder shot' }, { v: '第一人称', en: 'POV shot' },
  ] },
  { key: 'movement', label: '运镜', column: 'movement', options: [
    { v: '固定', en: 'static camera' }, { v: '推', en: 'push in' },
    { v: '拉', en: 'pull out' }, { v: '摇', en: 'pan' },
    { v: '移', en: 'tracking shot' }, { v: '跟', en: 'follow shot' },
    { v: '升降', en: 'crane shot' }, { v: '环绕', en: 'orbit shot' },
    { v: '手持', en: 'handheld camera' },
  ] },
  { key: 'composition', label: '构图', column: 'composition', options: [
    { v: '中心', en: 'center composition' }, { v: '三分', en: 'rule of thirds' },
    { v: '对称', en: 'symmetrical composition' }, { v: '引导线', en: 'leading lines' },
    { v: '框架式', en: 'frame within frame' }, { v: '留白', en: 'negative space' },
  ] },
  { key: 'lighting', label: '光线', column: 'lighting', options: [
    { v: '自然光', en: 'natural lighting' }, { v: '逆光', en: 'backlighting' },
    { v: '侧光', en: 'side lighting' }, { v: '顶光', en: 'top lighting' },
    { v: '霓虹', en: 'neon lighting' }, { v: '烛光', en: 'candlelight' },
    { v: '黄昏', en: 'golden hour' }, { v: '夜景', en: 'night scene' },
  ] },
  { key: 'atmosphere', label: '氛围', column: 'atmosphere', options: [
    { v: '温馨', en: 'warm' }, { v: '压抑', en: 'oppressive' },
    { v: '悬疑', en: 'suspenseful' }, { v: '史诗', en: 'epic' },
    { v: '治愈', en: 'healing' }, { v: '悲伤', en: 'sorrowful' },
  ] },
]

/** 原生支持反向提示词的 provider（其余 provider 由 shot-prompt 拼「避免：」后缀降级） */
export const NEGATIVE_NATIVE_PROVIDERS = ['dashscope']

/** 参与拼装的分镜行字段（全部可空；空值跳过） */
export interface ShotTagFields {
  shotType?: string | null
  angle?: string | null
  movement?: string | null
  composition?: string | null
  lighting?: string | null
  atmosphere?: string | null
}

/** 标签 → 注入短语（命中枚举用映射值，自定义文本原样透传，兼容历史自由文本） */
function tagEn(group: ShotTagGroup, value: string): string {
  return group.options.find((o) => o.v === value)?.en || value
}

/**
 * 中文镜头描述子句：`镜头:特写 过肩 推 三分，光线:霓虹，氛围:压抑。`
 * 六组全空返回 ''（调用方据此短路，旧分镜行为不变）。
 */
export function composeShotTagClauseZh(sb: ShotTagFields): string {
  const parts = SHOT_TAG_GROUPS
    .map((g) => ({ g, value: ((sb as Record<string, any>)[g.key] || '').toString().trim() }))
    .filter((p) => p.value)
  if (!parts.length) return ''
  const shot = parts.filter((p) => ['shotType', 'angle', 'movement', 'composition'].includes(p.g.key)).map((p) => p.value).join(' ')
  const light = parts.find((p) => p.g.key === 'lighting')?.value
  const mood = parts.find((p) => p.g.key === 'atmosphere')?.value
  let clause = `镜头:${shot}`
  if (light) clause += `，光线:${light}`
  if (mood) clause += `，氛围:${mood}`
  return `${clause}。`
}

/** 英文镜头描述子句（英文化链路用），结构同上 */
export function composeShotTagClauseEn(sb: ShotTagFields): string {
  const parts = SHOT_TAG_GROUPS
    .map((g) => ({ g, value: ((sb as Record<string, any>)[g.key] || '').toString().trim() }))
    .filter((p) => p.value)
  if (!parts.length) return ''
  const shot = parts.filter((p) => ['shotType', 'angle', 'movement', 'composition'].includes(p.g.key))
    .map((p) => tagEn(p.g, p.value)).join(', ')
  const light = parts.find((p) => p.g.key === 'lighting')
  const mood = parts.find((p) => p.g.key === 'atmosphere')
  let clause = `Camera: ${shot}`
  if (light) clause += `, lighting: ${tagEn(light.g, light.value)}`
  if (mood) clause += `, mood: ${tagEn(mood.g, mood.value)}`
  return `${clause}.`
}
