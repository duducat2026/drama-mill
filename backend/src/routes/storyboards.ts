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

/**
 * 分镜（镜头）增删改接口
 * 角色/道具与分镜是多对多关联表，读写都在这里收口；
 * 所有绑定（场景/角色/道具）必须先挂在所属集上，防止跨集偷挂资产。
 */
import { Hono } from 'hono'
import { eq } from 'drizzle-orm'
import { db, getInsertId, schema } from '../db/index.js'
import { success, created, now, badRequest } from '../utils/response.js'
import { toSnakeCase } from '../utils/transform.js'
import { assertEpisodeForActor, getStoryboardForActor } from '../services/project-access.js'
import { projectActor } from '../utils/workspace-scope.js'
import { localFileSize } from '../utils/storage.js'
import { invalidateStoryboardTranslations } from '../services/translate-source.js'
import { logTaskPayload, logTaskStart, logTaskSuccess } from '../utils/task-logger.js'

const app = new Hono()

// 分镜与角色/道具两张关联表结构同构，用列描述符把删旧插新逻辑收成一个助手
const CHAR_LINK = {
  table: schema.storyboardCharacters,
  sbCol: schema.storyboardCharacters.storyboardId,
  assetCol: schema.storyboardCharacters.characterId,
  key: 'characterId',
}
const PROP_LINK = {
  table: schema.storyboardProps,
  sbCol: schema.storyboardProps.storyboardId,
  assetCol: schema.storyboardProps.propId,
  key: 'propId',
}
type LinkSpec = typeof CHAR_LINK | typeof PROP_LINK

async function relinkAssets(spec: LinkSpec, storyboardId: number, assetIds: number[]) {
  await db.delete(spec.table).where(eq(spec.sbCol, storyboardId))
  const uniqueIds = [...new Set((assetIds || []).filter(Boolean))]
  if (!uniqueIds.length) return
  for (const assetId of uniqueIds) {
    await db.insert(spec.table).values({
      storyboardId,
      [spec.key]: assetId,
    } as any)
  }
}

async function readLinkedIds(spec: LinkSpec, storyboardId: number) {
  const rows = await db.select().from(spec.table).where(eq(spec.sbCol, storyboardId))
  return rows.map((row: any) => row[spec.key])
}

const syncStoryboardCharacters = (id: number, ids: number[]) => relinkAssets(CHAR_LINK, id, ids)
const syncStoryboardProps = (id: number, ids: number[]) => relinkAssets(PROP_LINK, id, ids)
const getStoryboardCharacterIds = (id: number) => readLinkedIds(CHAR_LINK, id)
const getStoryboardPropIds = (id: number) => readLinkedIds(PROP_LINK, id)

/** 场景/角色/道具必须都在该集已关联集合内，越权绑定直接抛错 */
async function validateStoryboardBindings(
  episodeId: number,
  sceneId: number | null | undefined,
  characterIds: number[] | undefined,
  propIds?: number[] | undefined,
) {
  const [sceneRows, characterRows, propRows] = await Promise.all([
    db.select().from(schema.episodeScenes).where(eq(schema.episodeScenes.episodeId, episodeId)),
    db.select().from(schema.episodeCharacters).where(eq(schema.episodeCharacters.episodeId, episodeId)),
    db.select().from(schema.episodeProps).where(eq(schema.episodeProps.episodeId, episodeId)),
  ])
  const boundSceneIds = new Set(sceneRows.map(r => r.sceneId))
  const boundCharacterIds = new Set(characterRows.map(r => r.characterId))
  const boundPropIds = new Set(propRows.map(r => r.propId))

  if ((propIds || []).some(id => !boundPropIds.has(id))) {
    throw new Error('prop_ids 必须来自当前集已关联道具')
  }
  if ((characterIds || []).some(id => !boundCharacterIds.has(id))) {
    throw new Error('character_ids 必须来自当前集已关联角色')
  }
  if (sceneId != null && !boundSceneIds.has(sceneId)) {
    throw new Error('scene_id 必须来自当前集已关联场景')
  }
}

// POST /storyboards —— 在指定集下创建镜头，同时落角色/道具关联
app.post('/', async (c) => {
  const body = await c.req.json()
  const episodeId = Number(body.episode_id)
  const ts = now()
  await assertEpisodeForActor(projectActor(c), episodeId, undefined, 'edit')
  logTaskStart('StoryboardAPI', 'create', { episodeId, sceneId: body.scene_id, shotNumber: body.storyboard_number || 1, characterIds: body.character_ids })
  logTaskPayload('StoryboardAPI', 'create body', body)
  await validateStoryboardBindings(episodeId, body.scene_id, body.character_ids, body.prop_ids)

  const res = await db.insert(schema.storyboards).values({
    duration: body.duration || 10,
    sceneId: body.scene_id,
    description: body.description,
    title: body.title,
    episodeId,
    storyboardNumber: body.storyboard_number || 1,
    createdAt: ts,
    updatedAt: ts,
  })
  const storyboardId = getInsertId(res)
  await syncStoryboardCharacters(storyboardId, body.character_ids || [])
  await syncStoryboardProps(storyboardId, body.prop_ids || [])
  const [result] = await db.select().from(schema.storyboards).where(eq(schema.storyboards.id, storyboardId))
  logTaskSuccess('StoryboardAPI', 'create', { shotNumber: result.storyboardNumber, episodeId: result.episodeId, storyboardId: result.id })
  return created(c, {
    ...toSnakeCase(result),
    character_ids: await getStoryboardCharacterIds(result.id),
    prop_ids: await getStoryboardPropIds(result.id),
  })
})

// GET /storyboards/:id —— 单个分镜全量行（列表轻投影后，编辑器选中时按需拉提示词等大字段）
app.get('/:id', async (c) => {
  const id = Number(c.req.param('id'))
  await getStoryboardForActor(projectActor(c), id, 'view')
  const [row] = await db.select().from(schema.storyboards).where(eq(schema.storyboards.id, id))
  return success(c, {
    ...toSnakeCase(row),
    // 与列表同口径：镜头视频文件大小（字节），无视频时为 null
    video_size: localFileSize(row.videoUrl || row.composedVideoUrl),
  })
})

// PUT /storyboards/:id —— body 里出现哪个 snake 字段就更新哪个 camel 列
app.put('/:id', async (c) => {
  const id = Number(c.req.param('id'))
  const body = await c.req.json()
  const storyboard = await getStoryboardForActor(projectActor(c), id, 'edit')
  logTaskStart('StoryboardAPI', 'update', { fields: Object.keys(body), episodeId: storyboard.episodeId, storyboardId: id })
  logTaskPayload('StoryboardAPI', 'update body', body)

  const fieldMap: Record<string, string> = {
    title: 'title', description: 'description', shot_type: 'shotType',
    angle: 'angle', movement: 'movement', duration: 'duration',
    video_prompt: 'videoPrompt',
    image_prompt: 'imagePrompt', scene_id: 'sceneId', location: 'location',
    time: 'time', atmosphere: 'atmosphere', result: 'result',
    // U6 镜头参数结构化五字段：composition/lighting 点选标签、negative_prompt 与扩写开关/产物
    composition: 'composition', lighting: 'lighting',
    negative_prompt: 'negativePrompt', prompt_extend: 'promptExtend',
    extended_prompt: 'extendedPrompt',
    bgm_prompt: 'bgmPrompt', sound_effect: 'soundEffect',
    video_url: 'videoUrl',
  }

  const updates: Record<string, any> = { updatedAt: now() }
  for (const [snakeKey, camelKey] of Object.entries(fieldMap)) {
    if (snakeKey in body) updates[camelKey] = body[snakeKey]
  }

  // 没传的绑定维度沿用库里现值参与校验，避免只改标题也触发误报
  await validateStoryboardBindings(
    storyboard.episodeId,
    'scene_id' in body ? body.scene_id : storyboard.sceneId,
    'character_ids' in body ? body.character_ids : await getStoryboardCharacterIds(id),
    'prop_ids' in body ? body.prop_ids : await getStoryboardPropIds(id),
  )

  if ('description' in body && body.description !== storyboard.description) {
    await invalidateStoryboardTranslations(id)
  }
  await db.update(schema.storyboards).set(updates).where(eq(schema.storyboards.id, id))
  if ('character_ids' in body) await syncStoryboardCharacters(id, body.character_ids || [])
  if ('prop_ids' in body) await syncStoryboardProps(id, body.prop_ids || [])
  logTaskSuccess('StoryboardAPI', 'update', { propIds: body.prop_ids, characterIds: body.character_ids, updatedFields: Object.keys(updates), storyboardId: id })
  return success(c)
})

// DELETE /storyboards/:id —— 先拆两张关联表再删主行
app.delete('/:id', async (c) => {
  const id = Number(c.req.param('id'))
  await getStoryboardForActor(projectActor(c), id, 'edit')
  await invalidateStoryboardTranslations(id)
  logTaskStart('StoryboardAPI', 'delete', { storyboardId: id })
  await db.delete(schema.storyboardCharacters).where(eq(schema.storyboardCharacters.storyboardId, id))
  await db.delete(schema.storyboardProps).where(eq(schema.storyboardProps.storyboardId, id))
  await db.delete(schema.storyboards).where(eq(schema.storyboards.id, id))
  logTaskSuccess('StoryboardAPI', 'delete', { storyboardId: id })
  return success(c)
})

export default app
