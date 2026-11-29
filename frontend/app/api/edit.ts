/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

import { api, authHeaders, BASE, redirectToLogin } from '~/api/core'

export const editAPI = {
  get: (epId: number) => api.get(`/episodes/${epId}/edit`),
  save: (epId: number, config: any) => api.put(`/episodes/${epId}/edit`, config),
  reset: (epId: number) => api.put(`/episodes/${epId}/edit`, { reset: true }),
  render: (epId: number) => api.post(`/episodes/${epId}/edit/render`, {}),
}

/** ZIP 必须带 Bearer 头；不能直接用 <a href>，否则浏览器不会携带当前登录凭证。 */
export async function downloadJianyingDraft(epId: number, input: {
  version: 5 | 6
  draftRoot: string
  draftName?: string
}): Promise<void> {
  const query = new URLSearchParams({
    version: String(input.version),
    draft_root: input.draftRoot.trim(),
  })
  if (input.draftName?.trim()) query.set('draft_name', input.draftName.trim())
  const response = await fetch(`${BASE}/episodes/${epId}/edit/jianying?${query}`, {
    headers: authHeaders(),
  })
  if (!response.ok) {
    if (response.status === 401) redirectToLogin(`/episodes/${epId}/edit`)
    let message = `导出失败 (${response.status})`
    try {
      const body = await response.json()
      message = body.message || message
    } catch { /* 网关错误页保持状态码提示 */ }
    throw new Error(message)
  }
  const blob = await response.blob()
  const disposition = response.headers.get('content-disposition') || ''
  const encoded = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
  let filename = input.draftName?.trim() || `剪映草稿-v${input.version}`
  try { if (encoded) filename = decodeURIComponent(encoded) } catch { /* 回退安全名称 */ }
  if (!/\.zip$/i.test(filename)) filename += '.zip'
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
