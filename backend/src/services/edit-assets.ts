/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U4 素材守门：只接受当前租户 DB 相对路径，并用 realpath 阻断软链逃逸。 */
import fs from 'node:fs'
import path from 'node:path'
import { buildAssetDir, categoryDir } from '../utils/storage.js'
import { EditError } from './edit-types.js'

const VIDEO_EXT = new Set(['.mp4', '.mov', '.webm', '.m4v'])
const AUDIO_EXT = new Set(['.mp3', '.wav', '.m4a', '.aac'])

function contained(root: string, candidate: string): boolean {
  const rel = path.relative(root, candidate)
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel))
}

/** 严格解析素材；与 getAbsolutePath 不同，绝不接受客户端绝对路径或跨租户前缀。 */
export function resolveEditAsset(
  relativePath: string,
  userId: number,
  dramaId: number,
  kind: 'video' | 'audio',
): { abs: string; relativePath: string } {
  const value = String(relativePath || '')
  const category = kind === 'video' ? 'videos' : 'audio'
  const prefix = `static/${category}/${userId}/${dramaId}/`
  if (!value.startsWith(prefix) || value.includes('\\') || /[\0\r\n]/.test(value) || /^[A-Za-z]:/.test(value)) {
    throw new EditError(400, `${kind === 'video' ? '视频' : '配音'}素材路径不属于当前项目或格式不安全`)
  }
  const rest = value.slice(prefix.length)
  const segments = rest.split('/')
  if (!rest || segments.some(seg => !seg || seg === '.' || seg === '..')) {
    throw new EditError(400, '素材路径包含非法目录段')
  }
  const ext = path.extname(rest).toLowerCase()
  if (!(kind === 'video' ? VIDEO_EXT : AUDIO_EXT).has(ext)) {
    throw new EditError(400, `不支持的${kind === 'video' ? '视频' : '音频'}素材格式：${ext || '未知'}`)
  }

  try {
    const root = fs.realpathSync(categoryDir(category))
    const tenantRoot = fs.realpathSync(buildAssetDir(category, userId, dramaId))
    const candidate = fs.realpathSync(path.join(tenantRoot, rest))
    if (!contained(root, tenantRoot) || !contained(tenantRoot, candidate) || !fs.statSync(candidate).isFile()) {
      throw new Error('path escaped tenant root')
    }
    return { abs: candidate, relativePath: value }
  } catch {
    throw new EditError(400, '素材文件不存在、不可读或已越出项目存储目录')
  }
}

/** 草稿资产名：保留扩展名，前缀使用稳定 storyboard/subtitle id，避免同名覆盖。 */
export function editAssetName(relativePath: string, ownerId: number | string): string {
  const ext = path.extname(relativePath).toLowerCase()
  const base = String(ownerId).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 48)
  return `${base}${ext}`
}
