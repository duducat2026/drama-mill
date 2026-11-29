/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** U5 媒体路径守门：只接受当前租户 DB 相对路径，并用 realpath 阻断软链逃逸。 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { buildAssetDir, categoryDir, staticRelPath } from '../utils/storage.js'
import { OverseasError } from './overseas-errors.js'
import type { TranslationScope } from './translate-crud.js'

const VIDEO_EXT = new Set(['.mp4', '.mov', '.webm', '.m4v'])
const FRAME_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp'])

function contained(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

function safeSegments(value: string): boolean {
  return !!value && !value.includes('\\') && !/[\0\r\n]/.test(value)
    && value.split('/').every((segment) => !!segment && segment !== '.' && segment !== '..')
}

function resolveOwned(scope: TranslationScope, category: 'videos' | 'images', relativePath: unknown, extensions: Set<string>) {
  const value = typeof relativePath === 'string' ? relativePath.trim() : ''
  const prefix = `static/${category}/${scope.userId}/${scope.dramaId}/`
  if (!value.startsWith(prefix) || !safeSegments(value.slice(prefix.length)) || !extensions.has(path.extname(value).toLowerCase())) {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '媒体路径不属于当前项目或格式不安全', 400)
  }
  try {
    const root = fs.realpathSync(categoryDir(category))
    const tenantRoot = fs.realpathSync(buildAssetDir(category, scope.userId, scope.dramaId))
    const candidate = fs.realpathSync(path.join(tenantRoot, value.slice(prefix.length)))
    if (!contained(root, tenantRoot) || !contained(tenantRoot, candidate) || !fs.statSync(candidate).isFile()) {
      throw new Error('media path escaped tenant root')
    }
    return { abs: candidate, relativePath: value }
  } catch {
    throw new OverseasError('INVALID_REMAKE_CONFIG', '媒体文件不存在、不可读或已越出项目存储目录', 400)
  }
}

export function resolveRemakeVideo(scope: TranslationScope, relativePath: unknown) {
  return resolveOwned(scope, 'videos', relativePath, VIDEO_EXT)
}

export function resolveRemakeFrame(scope: TranslationScope, relativePath: unknown) {
  const value = typeof relativePath === 'string' ? relativePath.trim() : ''
  const prefix = `static/images/${scope.userId}/${scope.dramaId}/u5-frames/${scope.episodeId}/`
  if (!value.startsWith(prefix)) throw new OverseasError('INVALID_REMAKE_CONFIG', '参考帧不属于当前集', 400)
  return resolveOwned(scope, 'images', value, FRAME_EXT)
}

export function createRemakeFramePath(scope: TranslationScope): { abs: string; relativePath: string } {
  const nested = `${scope.userId}/${scope.dramaId}/u5-frames/${scope.episodeId}`
  const directory = buildAssetDir('images', scope.userId, scope.dramaId)
  fs.mkdirSync(path.join(directory, 'u5-frames', String(scope.episodeId)), { recursive: true })
  const relativePath = staticRelPath('images', nested, `${randomUUID()}.jpg`)
  return { abs: path.join(directory, 'u5-frames', String(scope.episodeId), path.basename(relativePath)), relativePath }
}
