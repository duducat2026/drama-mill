/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

/**
 * 视频生成成本预估（U6）— 提交前给出「目录刊例价 / 用户折后价」双轨预估。
 * 价源唯一走 cost-price-lookup（目录价即刊例价链），与 recordVideoUsage 记账同式：
 * billingType='video_second' 时 cost = unitPrice × 秒数；不匹配或无价则 missing=true，
 * UI 显示「按入账为准」，绝不造第二个价源。
 */
import { lookupPrice } from './cost-price-lookup.js'

export interface VideoEstimateInput {
  provider?: string | null
  model: string
  /** 条数（批量=选中分镜数，单条=1） */
  count: number
  /** 每条时长（秒） */
  seconds: number
  userId?: number | null
}

export interface VideoEstimate {
  billingType: string | null
  unitListPrice: number | null
  unitUserPrice: number | null
  listPrice: number | null
  userPrice: number | null
  /** true = 无价/计费类型不匹配，预估不可用（按入账为准） */
  missing: boolean
}

const round2 = (n: number) => Math.round(n * 100) / 100
const round6 = (n: number) => Math.round(n * 1_000_000) / 1_000_000

export interface CostEstimate {
  cost: number
  missing: boolean
}

/** 图片预算预估与 recordImageUsage 使用同一查价链。 */
export async function estimateImageCost(input: {
  provider?: string | null
  model: string
  userId?: number | null
  count?: number
}): Promise<CostEstimate> {
  const price = await lookupPrice(input.provider, input.model, input.userId)
  if (!price || price.billingType !== 'image') return { cost: 0, missing: true }
  return { cost: round6((price.unitPrice || 0) * Math.max(1, Number(input.count) || 1)), missing: false }
}

/** Token 预算预估：调用方给出输入/输出 token 估计。 */
export async function estimateTokenCost(input: {
  provider?: string | null
  model: string
  inputTokens: number
  outputTokens: number
  userId?: number | null
}): Promise<CostEstimate> {
  const price = await lookupPrice(input.provider, input.model, input.userId)
  if (!price || price.billingType !== 'token') return { cost: 0, missing: true }
  const cost = (Math.max(0, input.inputTokens) * (price.inputPrice || 0)
    + Math.max(0, input.outputTokens) * (price.outputPrice || 0)) / 1_000_000
  return { cost: round6(cost), missing: false }
}

/** TTS 预算预估：char 单价按千字符计价。 */
export async function estimateTtsCost(input: {
  provider?: string | null
  model: string
  chars: number
  userId?: number | null
}): Promise<CostEstimate> {
  const price = await lookupPrice(input.provider, input.model, input.userId)
  if (!price || price.billingType !== 'char') return { cost: 0, missing: true }
  return { cost: round6((price.unitPrice || 0) * Math.max(0, input.chars) / 1000), missing: false }
}

/** 批量视频预估：用户价=lookupPrice(带 userId)（用户价命中即折后价），刊例价=lookupPrice(不带用户) */
export async function estimateVideoBatch(input: VideoEstimateInput): Promise<VideoEstimate> {
  const count = Math.max(1, Math.floor(Number(input.count) || 1))
  const seconds = Math.max(0, Number(input.seconds) || 0)
  const [userRow, listRow] = await Promise.all([
    lookupPrice(input.provider, input.model, input.userId),
    lookupPrice(input.provider, input.model, null),
  ])
  const usable = (row?: { billingType: string }) => row?.billingType === 'video_second'
  const unitUser = usable(userRow) ? (userRow!.unitPrice || 0) : null
  const unitList = usable(listRow) ? (listRow!.unitPrice || 0) : null
  return {
    billingType: userRow?.billingType || listRow?.billingType || null,
    unitUserPrice: unitUser,
    unitListPrice: unitList,
    userPrice: unitUser === null ? null : round2(unitUser * seconds * count),
    listPrice: unitList === null ? null : round2(unitList * seconds * count),
    missing: unitUser === null && unitList === null,
  }
}

export async function estimateVideoCost(input: VideoEstimateInput): Promise<CostEstimate> {
  const estimate = await estimateVideoBatch(input)
  return {
    cost: round6(estimate.userPrice ?? estimate.listPrice ?? 0),
    missing: estimate.missing,
  }
}
