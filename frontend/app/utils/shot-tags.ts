/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

/**
 * 镜头语言标签常量（前端侧，U6）— 分镜卡片六组下拉的数据源。
 * SHOT_TAG_GROUPS 字面量与 backend/src/utils/shot-tags.ts 逐字一致，
 * 由 backend/tests/shot-tags-consistency-structure.test.mjs 锁定，改一端必改另一端。
 */

export interface ShotTagOption { v: string; en: string }
export interface ShotTagGroup { key: string; label: string; column: string; options: ShotTagOption[] }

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

/** 分镜行的镜头参数视图（编辑表单初始值；自定义历史文本也并入 options 展示） */
export function shotTagModel(sb: Record<string, any>): Record<string, string> {
  const model: Record<string, string> = {}
  for (const g of SHOT_TAG_GROUPS) model[g.key] = sb?.[g.key] || ''
  return model
}

/** 下拉候选 = 枚举值 + 当前自定义值（兼容旧分镜自由文本，选择即覆盖） */
export function shotTagChoices(group: ShotTagGroup, current: string): string[] {
  const known = group.options.map((o) => o.v)
  return current && !known.includes(current) ? [current, ...known] : known
}
