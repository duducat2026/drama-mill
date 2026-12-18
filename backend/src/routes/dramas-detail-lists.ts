/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/**
 * 项目详情分页列表子路由（合并注册进 dramas.ts，先于 /:id 通配）：
 * GET /dramas/:id/episodes — 剧集列表分页（轻投影 + LIMIT/OFFSET + COUNT 下推）
 * GET /dramas/:id/assets?type= — 素材库按类分页（character/scene/prop 单表查询）
 * summary=1 只下发 counts 与集数组；资产全量数组不再随首屏下发
 */
import { Hono } from 'hono'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { badRequest, success } from '../utils/response.js'
import { toSnakeCase, toSnakeCaseArray } from '../utils/transform.js'
import { getProjectForActor } from '../services/project-access.js'
import { projectActor } from '../utils/workspace-scope.js'

const app = new Hono()

// 分页参数收敛：page>=1；page_size 默认 24、上限 100（单页渲染与图片加载量受控）
function readPager(c: any) {
  const page = Math.max(1, Number(c.req.query('page') || 1) || 1)
  const pageSize = Math.min(100, Math.max(1, Number(c.req.query('page_size') || 24) || 24))
  return { page, pageSize }
}

function paginationOf(page: number, pageSize: number, total: number) {
  return { page, page_size: pageSize, total, total_pages: Math.ceil(total / pageSize) }
}

// GET /dramas/:id/episodes — 剧集列表分页：与 summary 同款轻投影（has_script/has_video 布尔标记）
app.get('/:id/episodes', async (c) => {
  const id = Number(c.req.param('id'))
  await getProjectForActor(projectActor(c), id, 'view')
  const { page, pageSize } = readPager(c)

  const where = and(eq(schema.episodes.dramaId, id), isNull(schema.episodes.deletedAt))
  const [{ value: total }] = await db.select({ value: sql<number>`COUNT(*)` }).from(schema.episodes).where(where)
  const rows = await db.select({
    id: schema.episodes.id,
    episodeNumber: schema.episodes.episodeNumber,
    title: schema.episodes.title,
    status: schema.episodes.status,
    duration: schema.episodes.duration,
    resolution: schema.episodes.resolution,
    updatedAt: schema.episodes.updatedAt,
    hasScript: sql<number>`(script_content IS NOT NULL AND script_content <> '')`,
    hasVideo: sql<number>`(video_url IS NOT NULL AND video_url <> '')`,
  }).from(schema.episodes).where(where)
    .orderBy(schema.episodes.episodeNumber)
    .limit(pageSize)
    .offset((page - 1) * pageSize)

  return success(c, {
    items: rows.map(e => ({ ...toSnakeCase(e), has_script: !!e.hasScript, has_video: !!e.hasVideo })),
    pagination: paginationOf(page, pageSize, Number(total)),
  })
})

// GET /dramas/:id/assets?type=character|scene|prop — 素材库按类分页
// 列 = summary 轻列 + 卡片展示文本（appearance/styling/prompt/lighting/description/final_prompt）；
// 资产不过滤 deleted_at，沿用 summary 旧版全量数组口径
const ASSET_TYPES = ['character', 'scene', 'prop'] as const
type AssetType = typeof ASSET_TYPES[number]

function assetQuery(type: AssetType, dramaId: number) {
  if (type === 'character') {
    return db.select({
      id: schema.characters.id, dramaId: schema.characters.dramaId, name: schema.characters.name,
      role: schema.characters.role, imageUrl: schema.characters.imageUrl, sortOrder: schema.characters.sortOrder,
      localPath: schema.characters.localPath, createdAt: schema.characters.createdAt, updatedAt: schema.characters.updatedAt,
      appearance: schema.characters.appearance, styling: schema.characters.styling,
      description: schema.characters.description, finalPrompt: schema.characters.finalPrompt,
    }).from(schema.characters).where(eq(schema.characters.dramaId, dramaId)).orderBy(schema.characters.id)
  }
  if (type === 'scene') {
    return db.select({
      id: schema.scenes.id, dramaId: schema.scenes.dramaId, episodeId: schema.scenes.episodeId,
      location: schema.scenes.location, time: schema.scenes.time, imageUrl: schema.scenes.imageUrl,
      status: schema.scenes.status, storyboardCount: schema.scenes.storyboardCount,
      localPath: schema.scenes.localPath, createdAt: schema.scenes.createdAt, updatedAt: schema.scenes.updatedAt,
      prompt: schema.scenes.prompt, lighting: schema.scenes.lighting, finalPrompt: schema.scenes.finalPrompt,
    }).from(schema.scenes).where(eq(schema.scenes.dramaId, dramaId)).orderBy(schema.scenes.id)
  }
  return db.select({
    id: schema.props.id, dramaId: schema.props.dramaId, name: schema.props.name,
    type: schema.props.type, imageUrl: schema.props.imageUrl, localPath: schema.props.localPath,
    createdAt: schema.props.createdAt, updatedAt: schema.props.updatedAt,
    description: schema.props.description, finalPrompt: schema.props.finalPrompt,
  }).from(schema.props).where(eq(schema.props.dramaId, dramaId)).orderBy(schema.props.id)
}

function assetCountQuery(type: AssetType, dramaId: number) {
  const table = type === 'character' ? schema.characters : type === 'scene' ? schema.scenes : schema.props
  return db.select({ value: sql<number>`COUNT(*)` }).from(table).where(eq(table.dramaId, dramaId))
}

app.get('/:id/assets', async (c) => {
  const id = Number(c.req.param('id'))
  await getProjectForActor(projectActor(c), id, 'view')
  const type = c.req.query('type') as AssetType
  if (!ASSET_TYPES.includes(type)) return badRequest(c, 'type 必须是 character / scene / prop')
  const { page, pageSize } = readPager(c)

  const [{ value: total }] = await assetCountQuery(type, id)
  const rows = await assetQuery(type, id).limit(pageSize).offset((page - 1) * pageSize)
  return success(c, { items: toSnakeCaseArray(rows), pagination: paginationOf(page, pageSize, Number(total)) })
})

export default app