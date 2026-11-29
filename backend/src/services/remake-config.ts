/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 重制配置：完整替换、集内分镜校验、可见风格与参考帧归属。 */
import { and, asc, eq, isNull, or } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { OverseasError } from './overseas-errors.js'
import { parseRemakeConfig, type RemakeConfig } from './remake-protocol.js'
import { resolveRemakeFrame } from './remake-paths.js'
import type { TranslationScope } from './translate-crud.js'
import type { DbTransaction } from './nonmedia-task.js'

type RemakeDb = DbTransaction | typeof db

export async function listRemakeStoryboards(scope: TranslationScope, executor: RemakeDb = db) {
  return executor.select().from(schema.storyboards).where(and(
    eq(schema.storyboards.episodeId, scope.episodeId),
    isNull(schema.storyboards.deletedAt),
  )).orderBy(asc(schema.storyboards.storyboardNumber), asc(schema.storyboards.id))
}

export async function getVisibleRemakeStyle(scope: TranslationScope, styleValue: string, executor: RemakeDb = db) {
  const rows = await executor.select().from(schema.stylePresets).where(and(
    eq(schema.stylePresets.value, styleValue),
    eq(schema.stylePresets.isActive, true),
    or(isNull(schema.stylePresets.userId), eq(schema.stylePresets.userId, scope.userId)),
  ))
  const style = rows.find((row) => row.userId === scope.userId) || rows.find((row) => row.userId === null)
  if (!style) throw new OverseasError('INVALID_REMAKE_CONFIG', '出海风格不存在或不可用', 400)
  return style
}

function storedConfig(value: unknown): RemakeConfig | null {
  if (value == null || value === '') return null
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value
    return parseRemakeConfig(parsed)
  } catch (err) {
    if (err instanceof OverseasError) throw err
    throw new OverseasError('INVALID_REMAKE_CONFIG', '已保存的重制配置无法解析', 409)
  }
}

export async function getRemakeConfig(scope: TranslationScope): Promise<RemakeConfig | null> {
  const [episode] = await db.select({ remakeConfigJson: schema.episodes.remakeConfigJson })
    .from(schema.episodes).where(eq(schema.episodes.id, scope.episodeId)).limit(1)
  return storedConfig(episode?.remakeConfigJson)
}

/** 配置快照用于生成：重新校验风格、分镜顺序与帧文件，避免保存后被并发改动。 */
export async function validateRemakeConfig(scope: TranslationScope, raw: unknown, executor: RemakeDb = db) {
  const config = parseRemakeConfig(raw)
  const [style, storyboards] = await Promise.all([
    getVisibleRemakeStyle(scope, config.style_value, executor),
    listRemakeStoryboards(scope, executor),
  ])
  const byId = new Map(storyboards.map((storyboard) => [storyboard.id, storyboard]))
  for (const shot of config.shots) {
    const storyboard = byId.get(shot.storyboard_id)
    if (!storyboard) throw new OverseasError('INVALID_REMAKE_CONFIG', '分镜不属于当前集', 400)
    if (shot.reference_mode === 'previous') {
      const source = byId.get(shot.frame_source_storyboard_id || 0)
      if (!source || source.storyboardNumber >= storyboard.storyboardNumber) {
        throw new OverseasError('INVALID_REMAKE_CONFIG', '上一镜参考必须指向当前集更早的分镜', 400)
      }
    }
    if (shot.frame_path) resolveRemakeFrame(scope, shot.frame_path)
  }
  config.shots.sort((left, right) =>
    (byId.get(left.storyboard_id)?.storyboardNumber || 0) - (byId.get(right.storyboard_id)?.storyboardNumber || 0)
    || left.storyboard_id - right.storyboard_id)
  return { config, style, storyboards }
}

export async function saveRemakeConfig(scope: TranslationScope, raw: unknown) {
  const { config } = await validateRemakeConfig(scope, raw)
  await db.update(schema.episodes).set({
    remakeConfigJson: config,
    updatedAt: now(),
  }).where(eq(schema.episodes.id, scope.episodeId))
  return config
}
