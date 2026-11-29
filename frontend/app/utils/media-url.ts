const signedMediaUrls = new Map<string, string>()
const MAX_SIGNED_MEDIA_URLS = 3000

/** API 响应只把签名放在独立映射中，业务相对路径仍可安全回传后端。 */
export function rememberMediaUrls(values: Record<string, string> | undefined) {
  if (!values || typeof values !== 'object') return
  for (const [path, url] of Object.entries(values)) {
    if (typeof url !== 'string' || !url.includes('/api/v1/media/')) continue
    signedMediaUrls.delete(path)
    signedMediaUrls.set(path, url)
    signedMediaUrls.set(`/${path.replace(/^\/+/, '')}`, url)
    while (signedMediaUrls.size > MAX_SIGNED_MEDIA_URLS) {
      const oldest = signedMediaUrls.keys().next().value
      if (!oldest) break
      signedMediaUrls.delete(oldest)
    }
  }
}

export function clearMediaUrls() {
  signedMediaUrls.clear()
}

export function mediaUrl(value: unknown): string {
  const path = String(value || '').trim()
  if (!path) return ''
  if (/^(https?:|data:|blob:|\/)/i.test(path)) {
    if (path.includes('/api/v1/media/')) return path
    return signedMediaUrls.get(path) || path
  }
  return signedMediaUrls.get(path) || signedMediaUrls.get(`/${path}`) || `/${path.replace(/^\/+/, '')}`
}
