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

// U2 三层主体资产库 API（subjectAPI 经门面 ~/composables/useApi 汇总导出）
import { api } from './core'

export interface LibraryQuery {
  scope?: 'project' | 'subject' | 'official' | 'all'
  type?: 'character' | 'scene' | 'prop' | 'all'
  q?: string
  folder?: string
  trash?: boolean
  page?: number
  pageSize?: number
}

/** 主体库列表项：后端 unionAll 附加 assetType / layer 判别键（camelCase 输出） */
export interface SubjectItem {
  id: number
  name: string
  description?: string
  category?: string
  appearance?: string
  imageUrl?: string | null
  localPath?: string | null
  prompt?: string
  finalPrompt?: string
  seedValue?: number | string
  origin?: string
  officialKey?: string
  folder?: string | null
  biography?: string
  voiceId?: number | null
  dramaId?: number | null
  userId?: number | null
  deletedAt?: string | null
  createdAt?: string
  updatedAt?: string
  assetType: 'character' | 'scene' | 'prop'
  layer: 'project' | 'subject' | 'official'
  style_count?: number
}

export interface SubjectStyle {
  id: number
  assetId: number
  assetType?: string
  name: string
  prompt?: string | null
  imageUrl?: string | null
  localPath?: string | null
  sortOrder?: number
  createdAt?: string
}

export interface SubjectVersion {
  task_id: number
  image_url?: string
  local_path?: string
  frame_type?: string
  model?: string
  seed?: number | string
  created_at?: string
  is_current?: boolean
}

export const subjectAPI = {
  /** GET /assets/library — 三层 unionAll 列表（scope/type/q/folder/trash/分页） */
  library: (params: LibraryQuery = {}) => {
    const p = new URLSearchParams()
    if (params.scope) p.set('scope', params.scope)
    if (params.type && params.type !== 'all') p.set('type', params.type)
    if (params.q) p.set('q', params.q)
    if (params.folder) p.set('folder', params.folder)
    if (params.trash) p.set('trash', '1')
    if (params.page) p.set('page', String(params.page))
    if (params.pageSize) p.set('page_size', String(params.pageSize))
    const qs = p.toString()
    return api.get<{ items: SubjectItem[]; total: number }>(`/assets/library${qs ? `?${qs}` : ''}`)
  },
  /** 跨维搜索便捷面：scope=all 三层同查（@引用候选、搜索框共用） */
  searchAll: (type: string, q: string) =>
    api.get<{ items: SubjectItem[]; total: number }>(`/assets/library?type=${type}&scope=all&q=${encodeURIComponent(q || '')}`),
  folders: () => api.get<{ folders: string[] }>('/assets/folders'),
  /** 项目资产 → 我的主体（复制行，不复制文件） */
  saveAsSubject: (type: string, assetId: number) => api.post<{ id: number }>('/assets/subjects', { type, asset_id: assetId }),
  update: (type: string, id: number, data: any) => api.put(`/assets/subjects/${type}/${id}`, data),
  /** 软删进回收站（30 天） */
  del: (type: string, id: number) => api.del(`/assets/${type}/${id}`),
  restore: (type: string, id: number) => api.post(`/assets/${type}/${id}/restore`),
  purge: (type: string, id: number) => api.del(`/assets/${type}/${id}/purge`),
  /** 引用不复制：主体/官方行引入项目（幂等） */
  importTo: (dramaId: number, type: string, assetId: number) =>
    api.post<{ ref_id: number; duplicated: boolean }>('/assets/import', { drama_id: dramaId, type, asset_id: assetId }),
  /** 造型 CRUD（后端形状：/assets/:type/:id/styles[/:styleId]，列表直接返回数组） */
  styles: (type: string, id: number) => api.get<SubjectStyle[]>(`/assets/${type}/${id}/styles`),
  addStyle: (type: string, id: number, data: Partial<SubjectStyle>) => api.post<{ id: number }>(`/assets/${type}/${id}/styles`, data),
  updateStyle: (type: string, id: number, styleId: number, data: any) => api.put(`/assets/${type}/${id}/styles/${styleId}`, data),
  delStyle: (type: string, id: number, styleId: number) => api.del(`/assets/${type}/${id}/styles/${styleId}`),
  /** 设为当前造型（回写主表 image/prompt） */
  applyStyle: (type: string, id: number, styleId: number) => api.post(`/assets/${type}/${id}/styles/${styleId}/apply`),
  /** 版本历史（复用 completed 图像任务，零新表；列表直接返回数组） */
  versions: (type: string, id: number) => api.get<SubjectVersion[]>(`/assets/${type}/${id}/versions`),
  applyVersion: (type: string, id: number, taskId: number) =>
    api.post<{ image_url?: string }>(`/assets/${type}/${id}/versions/${taskId}/apply`),
}

// ---- admin: 官方主体管理（user_id IS NULL 强制，后台另走 /api/admin/official-assets） ----

export interface OfficialItem {
  id: number
  name: string
  asset_type?: 'character' | 'scene' | 'prop'
  official_key?: string
  folder?: string | null
  image_url?: string | null
  origin?: string
  created_at?: string
}

export const officialAPI = {
  list: (params: { type?: string; q?: string; page?: number; pageSize?: number } = {}) => {
    const p = new URLSearchParams()
    if (params.type && params.type !== 'all') p.set('type', params.type)
    if (params.q) p.set('q', params.q)
    if (params.page) p.set('page', String(params.page))
    if (params.pageSize) p.set('page_size', String(params.pageSize))
    const qs = p.toString()
    return api.get<{ items: OfficialItem[]; total: number }>(`/admin/official-assets${qs ? `?${qs}` : ''}`)
  },
  create: (type: string, data: any) => api.post<{ id: number }>('/admin/official-assets', { ...data, type }),
  update: (type: string, id: number, data: any) => api.put(`/admin/official-assets/${type}/${id}`, data),
  /** 下架 = 软删（官方行不做物理删除） */
  del: (type: string, id: number) => api.del(`/admin/official-assets/${type}/${id}`),
}
