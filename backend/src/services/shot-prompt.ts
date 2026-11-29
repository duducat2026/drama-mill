/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 */

/**
 * 镜头参数注入服务（U6）— 视频任务入队前统一预处理：
 * 1. 智能扩写：分镜开关开启且无既有扩写产物时调文本模型扩写一次并回写 extended_prompt（可编辑），
 *    重试/恢复链直接复用产物，不重复烧钱；
 * 2. 镜头标签：六组枚举拼装中文子句追加到 prompt 尾部（video_prompt 入库原文不动）；
 * 3. 反向提示词分流：原生支持的 provider 走独立参数，其余拼「避免：…」后缀（单点判定防双注入）。
 * 旧分镜（新列全空）整体短路透传，生成行为与升级前逐字节一致。
 */
import { eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { getTextConfig } from './ai.js'
import { withTextSlot } from '../utils/rate-config.js'
import { logTaskError, logTaskProgress } from '../utils/task-logger.js'
import { now } from '../utils/response.js'
import { NEGATIVE_NATIVE_PROVIDERS, composeShotTagClauseZh, type ShotTagFields } from '../utils/shot-tags.js'

/** 参与注入的分镜行字段（camelCase，drizzle storyboards 行的子集） */
export interface ShotPromptRow extends ShotTagFields {
  videoPrompt?: string | null
  description?: string | null
  negativePrompt?: string | null
  promptExtend?: number | null
  extendedPrompt?: string | null
}

export interface ShotPromptResult {
  prompt: string
  negativePrompt?: string
  extended?: boolean
}

/**
 * 对一次视频提交做镜头参数注入。返回 null 表示无需注入（旧分镜/字段缺失），调用方保持原 params。
 * provider 决定反向提示词形态；扩写失败吞异常继续走原提示词（生成不被扩写卡死）。
 */
export async function composeShotPrompt(
  sb: ShotPromptRow,
  provider: string,
  ctx: { storyboardId: number; userId?: number | null; workspaceId?: number | null },
  basePrompt = '',
): Promise<ShotPromptResult | null> {
  const negative = (sb.negativePrompt || '').trim()
  const tagClause = composeShotTagClauseZh(sb)
  const extended = await maybeExtendPrompt(sb, ctx)
  if (!tagClause && !negative && !extended) return null

  // 主体优先级：扩写产物 > 调用方成品（已含 @图片N 索引解析）> 入库 video_prompt > description
  let prompt = (extended || basePrompt.trim() || sb.videoPrompt || sb.description || '').trim()
  if (tagClause && !prompt.includes(tagClause)) prompt = `${prompt} ${tagClause}`
  const native = NEGATIVE_NATIVE_PROVIDERS.includes((provider || '').toLowerCase())
  if (negative && !native) prompt = `${prompt} 避免：${negative}。`
  return {
    prompt,
    negativePrompt: negative && native ? negative : undefined,
    extended: !!extended,
  }
}

/** 智能扩写：开关开启且无既有产物时扩写一次并回写；返回本次生效的扩写文本（失败返回 ''） */
async function maybeExtendPrompt(sb: ShotPromptRow, ctx: { storyboardId: number; userId?: number | null; workspaceId?: number | null }): Promise<string> {
  if (!sb.promptExtend) return ''
  if ((sb.extendedPrompt || '').trim()) return sb.extendedPrompt!.trim()
  const base = (sb.videoPrompt || sb.description || '').trim()
  if (!base) return ''
  try {
    const text = await runExtendCall(base, ctx.userId, ctx.workspaceId)
    if (!text) return ''
    await db.update(schema.storyboards)
      .set({ extendedPrompt: text, updatedAt: now() })
      .where(eq(schema.storyboards.id, ctx.storyboardId))
    logTaskProgress('ShotPrompt', 'prompt-extended', { storyboardId: ctx.storyboardId, chars: text.length })
    return text
  } catch (err) {
    // 扩写失败不阻断生成：回退原提示词，用户可在卡片上修正后重试
    logTaskError('ShotPrompt', 'prompt-extend-failed', { storyboardId: ctx.storyboardId, message: (err as Error).message })
    return ''
  }
}

const EXTEND_SYSTEM = '你是短剧分镜提示词扩写助手。把用户的分镜画面描述扩写为一段更具体、可直接驱动视频模型的中文提示词：'
  + '补充运镜与画面节奏细节、强化空间与光影，保持原意与既有引用语法（@角色名 等）不变，不新增剧情元素。只输出扩写结果。'

/** OpenAI 兼容 chat/completions 直连（与设置页测同一链路策略；文本并发受 TEXT_AI 闸门约束） */
async function runExtendCall(base: string, userId?: number | null, workspaceId?: number | null): Promise<string> {
  const config = await getTextConfig(userId ?? undefined, workspaceId)
  const url = `${(config.baseUrl || '').replace(/\/+$/, '')}/chat/completions`
  const resp = await withTextSlot(() => fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: 'system', content: EXTEND_SYSTEM },
        { role: 'user', content: base },
      ],
      temperature: config.temperature ?? 0.7,
      max_tokens: 1024,
    }),
    signal: AbortSignal.timeout(60_000),
  }))
  if (!resp.ok) throw new Error(`文本服务 ${resp.status}`)
  const data = await resp.json() as any
  return (data?.choices?.[0]?.message?.content || '').toString().trim()
}
