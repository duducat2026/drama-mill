/**
 * Drama Mill — AI 短剧自动化生产平台
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** U8 私有媒体路径白名单与规范化；不依赖数据库，供登记、响应与测试共用。 */
const PRIVATE_CATEGORIES = new Set(['images', 'videos', 'merged', 'uploads', 'audio', 'temp'])

export function normalizePrivateMediaPath(value: string): string | null {
  const rel = String(value || '').replace(/^\/+/, '')
  const segments = rel.split('/')
  if (segments.length < 3 || segments[0] !== 'static' || !PRIVATE_CATEGORIES.has(segments[1])) return null
  if (rel.length > 512 || segments.some(segment => !segment || segment === '.' || segment === '..' || segment.includes('\\') || /[\0\r\n]/.test(segment))) {
    return null
  }
  return rel
}

export function privateStaticPath(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const match = /^\/?(static\/(?:images|videos|merged|uploads|audio|temp)\/[^?#]+)(?:[?#].*)?$/.exec(value.trim())
  return match ? normalizePrivateMediaPath(match[1]) : null
}
