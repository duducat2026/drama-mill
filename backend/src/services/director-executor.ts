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
 * U1 计划执行编排器 — 确认闸门通过后唯一允许写库的入口。
 * 口径对齐既有路由（不重构它们）：
 * - dramas 插入对齐 routes/dramas.ts POST /
 * - novels 插入对齐 routes/production-batch.ts upload（建剧+入文库+组批）
 * 附件白名单：plan.novel.upload_path 只接受 STORAGE_ROOT/uploads 下的真实文件，
 * path.resolve 后前缀复核，杜绝 Agent 臆造路径导致的目录穿越。
 */
import fs from 'fs'
import path from 'path'
import { createHash } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { db, getInsertId, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { getStorageRoot } from '../utils/storage-core.js'
import { countChars, detectChapters } from './novel-split.js'
import { extractNovelText, NOVEL_EXT } from '../routes/novels.js'
import { createBatch, startBatch } from './production-batch.js'
import { logTaskError } from '../utils/task-logger.js'
import { copySubjectIntoDrama, getSubjectForActor, importToDrama, isAssetType } from './subject-assets.js'
import { queueCharacterTurnaround } from './asset-images.js'
import { getNovelForActor, grantFullProjectToCreator } from './project-access.js'
import { workspacesEnabled, type ProjectActor, type WorkspaceContext } from '../utils/workspace-scope.js'
import type { AuthUser } from './auth.js'

export interface DirectorPlan {
  action?: string
  title?: string
  novel?: { upload_path?: string; existing_id?: number }
  episodes_target?: number
  split_template_id?: number
  style?: string
  aspect_ratio?: string
  pipeline?: string[]
  estimated_cost?: number | null
  /** U2：引用主体资产（官方/自有），执行后建引用行；角色类另拷项目行并排队三视图 */
  assets?: { type?: string; asset_id?: number }[]
}

export interface ExecuteResult {
  ok: boolean
  drama_id?: number
  novel_id?: number
  batch_id?: number
  imported_assets?: number[]
  error?: string
}

const ASPECTS = new Set(['16:9', '9:16', '1:1'])

/** 附件路径白名单解析：仅 STORAGE_ROOT/uploads 下、仅小说扩展名、必须存在 */
function resolveUploadPath(raw: string): string | { error: string } {
  // 兼容两种回传形状："uploads/x.txt" 与静态 URL 形 "static/uploads/x.txt"
  const rel = raw.replace(/^\/+/, '').replace(/^static\//, '')
  if (rel.includes('..')) return { error: '附件路径不合法' }
  const root = getStorageRoot()
  const abs = path.resolve(root, rel)
  const uploadsDir = path.join(root, 'uploads')
  if (abs !== uploadsDir && !abs.startsWith(uploadsDir + path.sep)) {
    return { error: '附件只能来自 uploads 目录' }
  }
  const ext = abs.slice(abs.lastIndexOf('.')).toLowerCase()
  if (!NOVEL_EXT.has(ext)) return { error: '仅支持 .txt / .md / .docx 附件' }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return { error: '附件文件不存在' }
  if (fs.statSync(abs).size > 10 * 1024 * 1024) return { error: '附件超过 10MB' }
  return abs
}

/**
 * 执行创作计划：附件/已有小说 → 建项目 → 入文库 → createBatch(full) → startBatch。
 * 目标集数换算：episodes_target 反推 targetChars（总字数/集数），夹逼到安全区间；
 * 拆分模版可用时沿用其默认参数（与 upload 路由一致）。
 */
export async function executePlan(plan: DirectorPlan, userId: number, workspace?: WorkspaceContext): Promise<ExecuteResult> {
  try {
    if (workspacesEnabled() && !workspace) return { ok: false, error: '工作室上下文缺失' }
    if (plan.action !== 'create_series') return { ok: false, error: '不支持的计划动作' }
    const title = (plan.title || '').trim().slice(0, 120)
    if (!title) return { ok: false, error: '计划缺少项目名' }
    const actor: ProjectActor = { user: { id: userId } as AuthUser, workspace }

    // 1) 定位小说内容（附件读文本 / 复用已有小说）
    let novelId = 0
    let content = ''
    let fileName = ''
    const existingId = Number(plan.novel?.existing_id) || 0
    if (existingId) {
      const novel = await getNovelForActor(actor, existingId, 'edit')
      novelId = novel.id
      content = novel.content || ''
      fileName = novel.fileName || `${novel.title}.txt`
      // create_series 语义 = 新项目自有剧集：已拆分的小说重置状态，让批次重新拆分
      if (novel.splitStatus === 'split' || novel.splitStatus === 'failed') {
        await db.update(schema.novels)
          .set({ splitStatus: 'uploaded', splitError: null, updatedAt: now() })
          .where(eq(schema.novels.id, novel.id))
      }
    } else if (plan.novel?.upload_path) {
      const resolved = resolveUploadPath(String(plan.novel.upload_path))
      if (typeof resolved !== 'string') return { ok: false, error: resolved.error }
      const buffer = fs.readFileSync(resolved)
      content = await extractNovelText(path.basename(resolved), buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength))
      if (!content) return { ok: false, error: '附件内容为空或无法解析' }
      fileName = path.basename(resolved)
    } else {
      return { ok: false, error: '计划缺少小说来源（附件或已有小说）' }
    }

    const ts = now()
    const aspect = ASPECTS.has(plan.aspect_ratio || '') ? plan.aspect_ratio! : '16:9'

    // 2) 建项目（对齐 routes/dramas.ts POST /；existing 分支同样新建项目——
    //    create_series 语义即「新剧」，复用旧剧请走原生产页）
    const dramaRes = await db.insert(schema.dramas).values({
      title,
      description: `创作导演计划（${fileName}）`,
      style: (plan.style || '3d').slice(0, 32),
      aspectRatio: aspect,
      status: 'draft',
      userId,
      workspaceId: workspace?.id ?? null,
      createdAt: ts,
      updatedAt: ts,
    })
    const dramaId = getInsertId(dramaRes)
    if (workspacesEnabled() && workspace?.type === 'team') {
      await grantFullProjectToCreator(dramaId, workspace.id, userId)
    }

    // 3) 小说入库 / 挂接（对齐 production-batch upload 字段口径）
    if (!novelId) {
      const novelRes = await db.insert(schema.novels).values({
        dramaId,
        title,
        fileName,
        content,
        charCount: countChars(content),
        chapterCount: detectChapters(content).length,
        splitStatus: 'uploaded',
        userId,
        workspaceId: workspace?.id ?? null,
        createdAt: ts,
        updatedAt: ts,
      })
      novelId = getInsertId(novelRes)
    } else {
      await db.update(schema.novels)
        .set({ dramaId, updatedAt: ts })
        .where(eq(schema.novels.id, novelId))
    }

    // 4) 组批参数：目标集数反推每集字数（600-6000 夹逼），模版默认值兜底
    const totalChars = countChars(content)
    const episodes = Math.min(100, Math.max(1, Math.floor(plan.episodes_target || 12)))
    let targetChars = Math.min(6000, Math.max(600, Math.round(totalChars / episodes)))
    let splitPrompt: string | undefined
    let splitMode: 'chars' | 'paragraphs' | undefined
    let paragraphsPerEpisode: number | undefined
    const templateId = Number(plan.split_template_id) || 0
    if (templateId) {
      const [tpl] = await db.select().from(schema.novelSplitTemplates)
        .where(eq(schema.novelSplitTemplates.id, templateId))
      const usable = tpl && tpl.isActive !== false && (workspacesEnabled()
        ? tpl.userId === null || (workspace ? tpl.workspaceId === workspace.id : false)
        : tpl.userId === null || tpl.userId === userId)
      if (usable) {
        splitPrompt = tpl.prompt || undefined
        if (tpl.splitMode === 'paragraphs') {
          splitMode = 'paragraphs'
          paragraphsPerEpisode = tpl.defaultParagraphs ?? undefined
        } else if (tpl.defaultTargetChars) {
          targetChars = tpl.defaultTargetChars
        }
      }
    }

    // 5) 批次编排并启动（full 模式 = 拆分→提取→分镜→视频 全链）
    const batchId = await createBatch(
      userId, [{ novelId, dramaId }], targetChars, splitPrompt,
      { mode: 'full', splitMode, paragraphsPerEpisode, workspaceId: workspace?.id },
    )
    startBatch(batchId, userId)

    // 6) U2 主体引用：建引用行（不复制文件）；角色另拷项目行排队三视图四帧。
    //    引用是增强项：单条失败不中断不回滚批次，记日志继续
    const imported = await attachPlanAssets(plan, actor, dramaId)

    return { ok: true, drama_id: dramaId, novel_id: novelId, batch_id: batchId, imported_assets: imported }
  } catch (err: any) {
    logTaskError('director-executor', `执行创作计划失败 user=${userId}`, err)
    return { ok: false, error: err?.message || '计划执行失败' }
  }
}

/** U2 引用链：逐条校验主体归属→建引用行；character 额外项目行复制 + turnaround 排队 */
async function attachPlanAssets(plan: DirectorPlan, actor: ProjectActor, dramaId: number): Promise<number[]> {
  const imported: number[] = []
  for (const asset of (plan.assets || []).slice(0, 20)) {
    const type = asset?.type
    const assetId = Number(asset?.asset_id) || 0
    if (!isAssetType(type) || !assetId) continue
    try {
      await getSubjectForActor(type, assetId, actor)
      await importToDrama(actor, dramaId, type, assetId)
      if (type === 'character') {
        const { id: copyId } = await copySubjectIntoDrama(type, assetId, dramaId, actor.workspace?.id)
        await queueCharacterTurnaround(copyId, null, { sourceAssetId: assetId, userId: actor.user.id })
      }
      imported.push(assetId)
    } catch (err: any) {
      logTaskError('director-executor', `主体引用失败 asset=${type}:${assetId} drama=${dramaId}`, err)
    }
  }
  return imported
}

/** plan_hash：canonical JSON 的 sha256 前 12 位（消除键序抖动，端点与回写方共用） */
export function planHash(plan: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(plan)))
    .digest('hex').slice(0, 12)
}

/** 对象键排序的稳定序列化，消除 JSON.stringify 键序不稳定 */
function canonicalize(value: any): any {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value).sort().map(k => [k, canonicalize(value[k])]),
    )
  }
  return value
}
