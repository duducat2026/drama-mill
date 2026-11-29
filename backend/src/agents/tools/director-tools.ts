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
 * U1 director Agent — 只读工具面白名单。
 * 纪律：本文件禁止出现任何 db.insert/update/delete —— 写库动作只能经
 * 计划确认闸门由服务端编排器（services/director-executor.ts）执行，
 * Agent 结构上无法自主产生费用（agent-chat-structure 测试反向锁定）。
 * 每个工具 execute 先取 getUserId，缺失即拒，杜绝无主调用。
 */
import { createTool } from '@mastra/core/tools'
import { z } from 'zod'
import { and, eq, inArray, isNull, or } from 'drizzle-orm'
import { db, schema } from '../../db/index.js'
import { getUserId, getWorkspaceId } from '../context.js'
import { estimateVideoBatch } from '../../services/cost-estimate.js'
import { accessibleDramaIds, noProjectsCondition } from '../../services/project-access.js'
import { getWorkspaceContext } from '../../services/workspace-context.js'
import { workspacesEnabled, type ProjectActor } from '../../utils/workspace-scope.js'
import type { AuthUser } from '../../services/auth.js'

/** 会话用户缺失 = 上下文装配错误，宁可拒绝也不做无主查询 */
function requireUserId(context: any): number | { error: string } {
  const userId = getUserId(context?.requestContext)
  if (!userId) return { error: 'No user bound to this agent session' }
  return userId
}

/** 工具执行时重新解析 active membership，避免长流期间角色变更后继续使用旧上下文。 */
async function actorForTool(context: any, userId: number): Promise<ProjectActor | { error: string }> {
  const user = { id: userId } as AuthUser
  if (!workspacesEnabled()) return { user }
  const workspaceId = getWorkspaceId(context?.requestContext)
  if (!workspaceId) return { error: 'No workspace bound to this agent session' }
  const workspace = await getWorkspaceContext(userId, workspaceId)
  if (!workspace) return { error: 'Workspace membership is no longer active' }
  return { user, workspace }
}

/** 主体行只读查询（U2）：自有层当前工作室 / 官方层 user_id IS NULL，工具面零写库 */
async function querySubjectAssets(actor: ProjectActor, type: 'character' | 'scene' | 'prop', keyword: string | undefined, official: boolean) {
  const table = type === 'character' ? schema.characters : type === 'scene' ? schema.scenes : schema.props
  const nameCol = type === 'scene' ? (table as any).location : (table as any).name
  const rows = await db.select({
    id: table.id,
    name: nameCol,
    imageUrl: table.imageUrl,
    origin: table.origin,
  }).from(table).where(and(
    isNull(table.dramaId), isNull(table.deletedAt),
    official ? and(isNull(table.userId), eq(table.origin, 'official'))
      : actor.workspace ? eq(table.workspaceId, actor.workspace.id) : eq(table.userId, actor.user.id),
  ))
  const kw = (keyword || '').trim()
  const list = kw ? rows.filter(r => String(r.name || '').includes(kw)) : rows
  return list.slice(0, 50).map(r => ({ asset_id: r.id, type, name: r.name, has_image: !!r.imageUrl, origin: official ? 'official' : 'user' }))
}

export const directorTools = {
  listMyNovels: createTool({
    id: 'list_my_novels',
    description: 'List the current user\'s novels in the document library (id, title, char_count, episode hints). Use to find an existing novel for a creation plan.',
    inputSchema: z.object({ keyword: z.string().optional() }),
    execute: async (input, context) => {
      const userId = requireUserId(context)
      if (typeof userId !== 'number') return userId
      const actor = await actorForTool(context, userId)
      if ('error' in actor) return actor
      const scope = actor.workspace ? eq(schema.novels.workspaceId, actor.workspace.id) : eq(schema.novels.userId, userId)
      const accessible = await accessibleDramaIds(actor)
      const projectScope = accessible
        ? or(
          accessible.size ? inArray(schema.novels.dramaId, [...accessible]) : noProjectsCondition(),
          and(isNull(schema.novels.dramaId), eq(schema.novels.userId, userId)),
        )
        : undefined
      const rows = await db.select({
        id: schema.novels.id,
        title: schema.novels.title,
        charCount: schema.novels.charCount,
        chapterCount: schema.novels.chapterCount,
        dramaId: schema.novels.dramaId,
      }).from(schema.novels)
        .where(and(isNull(schema.novels.deletedAt), scope, projectScope))
      const kw = (input?.keyword || '').trim()
      // 排除预拆分产生的分卷记录（标题尾号 -NN），避免把单卷当整本小说入计划
      const main = rows.filter(r => !/-\d{1,3}$/.test((r.title || '').trim()))
      const list = (kw ? main.filter(r => (r.title || '').includes(kw)) : main)
        .sort((a, b) => (b.charCount || 0) - (a.charCount || 0))
      return { novels: list.slice(0, 50), total: list.length }
    },
  }),

  listSplitTemplates: createTool({
    id: 'list_split_templates',
    description: 'List novel split templates available to the user (system built-in + own). Returns id, name, description, split_mode, default target chars/paragraphs.',
    inputSchema: z.object({}),
    execute: async (_input, context) => {
      const userId = requireUserId(context)
      if (typeof userId !== 'number') return userId
      const actor = await actorForTool(context, userId)
      if ('error' in actor) return actor
      const rows = await db.select().from(schema.novelSplitTemplates)
        .where(and(
          eq(schema.novelSplitTemplates.isActive, true),
          or(isNull(schema.novelSplitTemplates.userId), actor.workspace
            ? eq(schema.novelSplitTemplates.workspaceId, actor.workspace.id)
            : eq(schema.novelSplitTemplates.userId, userId)),
        ))
      return {
        templates: rows.map(t => ({
          id: t.id, name: t.name, description: t.description || '',
          split_mode: t.splitMode, default_target_chars: t.defaultTargetChars,
          default_paragraphs: t.defaultParagraphs,
        })),
      }
    },
  }),

  listStylePresets: createTool({
    id: 'list_style_presets',
    description: 'List visual style presets usable for a new project (value key, name, description). Put the chosen value into the plan as style.',
    inputSchema: z.object({}),
    execute: async (_input, context) => {
      const userId = requireUserId(context)
      if (typeof userId !== 'number') return userId
      const actor = await actorForTool(context, userId)
      if ('error' in actor) return actor
      const rows = await db.select({
        value: schema.stylePresets.value,
        name: schema.stylePresets.name,
        description: schema.stylePresets.description,
      }).from(schema.stylePresets)
        .where(and(
          eq(schema.stylePresets.isActive, true),
          or(isNull(schema.stylePresets.userId), actor.workspace
            ? eq(schema.stylePresets.workspaceId, actor.workspace.id)
            : eq(schema.stylePresets.userId, userId)),
        ))
      return { styles: rows.slice(0, 60) }
    },
  }),

  findDramaByTitle: createTool({
    id: 'find_drama_by_title',
    description: 'Search the current user\'s existing projects by title keyword, to reuse a project instead of creating a duplicate.',
    inputSchema: z.object({ keyword: z.string().min(1) }),
    execute: async (input, context) => {
      const userId = requireUserId(context)
      if (typeof userId !== 'number') return userId
      const actor = await actorForTool(context, userId)
      if ('error' in actor) return actor
      const accessible = await accessibleDramaIds(actor)
      const rows = await db.select({
        id: schema.dramas.id,
        title: schema.dramas.title,
        status: schema.dramas.status,
      }).from(schema.dramas)
        .where(and(
          isNull(schema.dramas.deletedAt),
          actor.workspace ? eq(schema.dramas.workspaceId, actor.workspace.id) : eq(schema.dramas.userId, userId),
          accessible ? (accessible.size ? inArray(schema.dramas.id, [...accessible]) : noProjectsCondition()) : undefined,
        ))
      const kw = (input?.keyword || '').trim()
      return { dramas: rows.filter(r => (r.title || '').includes(kw)).slice(0, 20) }
    },
  }),

  listSubjectAssets: createTool({
    id: 'list_subject_assets',
    description: 'List the current user\'s own subject assets (reusable character/scene/prop master rows, drama_id NULL). Use returned asset_id in plan.assets entries with origin "user".',
    inputSchema: z.object({ type: z.enum(['character', 'scene', 'prop']).default('character'), keyword: z.string().optional() }),
    execute: async (input, context) => {
      const userId = requireUserId(context)
      if (typeof userId !== 'number') return userId
      const actor = await actorForTool(context, userId)
      if ('error' in actor) return actor
      return { assets: await querySubjectAssets(actor, input?.type || 'character', input?.keyword, false) }
    },
  }),

  listOfficialAssets: createTool({
    id: 'list_official_assets',
    description: 'List platform official subject assets (user_id NULL, origin official). Use returned asset_id in plan.assets entries with origin "official"; importing creates a reference only.',
    inputSchema: z.object({ type: z.enum(['character', 'scene', 'prop']).default('character'), keyword: z.string().optional() }),
    execute: async (input, context) => {
      const userId = requireUserId(context)
      if (typeof userId !== 'number') return userId
      const actor = await actorForTool(context, userId)
      if ('error' in actor) return actor
      return { assets: await querySubjectAssets(actor, input?.type || 'character', input?.keyword, true) }
    },
  }),

  estimateSeriesCost: createTool({
    id: 'estimate_series_cost',
    description: 'Estimate the video production cost of a plan: episodes x avg shots per episode x seconds per shot at current catalog prices. Call before emitting the plan block; put the returned user_price into plan.estimated_cost.',
    inputSchema: z.object({
      episodes: z.number().int().min(1).max(100),
      shots_per_episode: z.number().int().min(1).max(50).default(12),
      seconds_per_shot: z.number().min(1).max(15).default(10),
      video_model: z.string().optional(),
    }),
    execute: async (input, context) => {
      const userId = requireUserId(context)
      if (typeof userId !== 'number') return userId
      const actor = await actorForTool(context, userId)
      if ('error' in actor) return actor
      const episodes = Math.min(100, Math.max(1, Math.floor(input.episodes)))
      const shotsPerEpisode = Math.min(50, Math.max(1, Math.floor(input.shots_per_episode ?? 12)))
      const secondsPerShot = Math.min(15, Math.max(1, input.seconds_per_shot ?? 10))
      const count = Math.max(1, episodes * shotsPerEpisode)
      const est = await estimateVideoBatch({
        model: input.video_model || '', count, seconds: secondsPerShot,
        userId: actor.workspace?.type === 'team' ? null : userId,
      })
      return {
        count, seconds_per_shot: secondsPerShot,
        list_price: est.listPrice, user_price: est.userPrice, missing: est.missing,
        note: est.missing ? '价格不可得：计划里 estimated_cost 填 null 并提示以入账为准' : 'estimated_cost 用 user_price',
      }
    },
  }),
}
