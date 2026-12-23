/*
 * Drama Mill — AI 短剧生成平台
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */
/**
 * 本地 static 参考素材归属复核：平台路径只允许引用当前用户/工作室已登记的媒体，
 * 防止跨租户借参考图之名读取他人私有素材；对外 API Key 一律只收公网 HTTPS。
 */
import { eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { OpenApiError } from './open-api-errors.js'
import type { OpenApiPrincipal } from './open-api-types.js'

const REF_KEYS = [
  'reference_images', 'reference_image_urls', 'reference_video_urls', 'reference_audio_urls',
  'image_url', 'first_frame_url', 'last_frame_url',
] as const

/** 收集参数中的平台本地 static 路径（归一为带前导斜杠形式） */
export function localStaticRefs(params: Record<string, unknown>): string[] {
  const values: string[] = []
  for (const key of REF_KEYS) {
    const raw = params[key]
    const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : []
    for (const item of list) {
      if (typeof item === 'string' && /^\/?static\//.test(item.trim())) {
        values.push(`/${item.trim().replace(/^\/+/, '')}`)
      }
    }
  }
  return Array.from(new Set(values))
}

export async function assertLocalReferenceOwnership(
  principal: OpenApiPrincipal, params: Record<string, unknown>,
): Promise<void> {
  const refs = localStaticRefs(params)
  if (!refs.length) return
  if (principal.source !== 'playground') {
    throw new OpenApiError('REFERENCE_FORBIDDEN', '开放 API 参考素材仅接受公网 HTTPS 地址', 403)
  }
  for (const ref of refs) {
    const [media] = await db.select({
      userId: schema.mediaObjects.userId,
      workspaceId: schema.mediaObjects.workspaceId,
      deletedAt: schema.mediaObjects.deletedAt,
    }).from(schema.mediaObjects).where(eq(schema.mediaObjects.path, ref.slice(1))).limit(1)
    const owned = !!media && !media.deletedAt && (
      media.userId === principal.userId
      || (principal.workspaceId != null && media.workspaceId === principal.workspaceId)
    )
    if (!owned) throw new OpenApiError('REFERENCE_FORBIDDEN', `参考素材不属于当前工作室：${ref}`, 403)
  }
}