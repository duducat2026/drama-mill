/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0 licensed.
 */

/** archiver 流式打包；大视频不读入内存，临时 ZIP 在响应结束后由路由回收。 */
import fs from 'node:fs'
import path from 'node:path'
import { ZipArchive } from 'archiver'
import { getStorageRoot } from '../utils/storage.js'
import type { JianyingDraftBundle } from './jianying-draft.js'

export interface JianyingZipFile {
  zipPath: string
  tempDir: string
  zipName: string
  size: number
}

export async function createJianyingZip(
  draft: JianyingDraftBundle,
  tempRoot = path.join(getStorageRoot(), 'temp'),
): Promise<JianyingZipFile> {
  fs.mkdirSync(tempRoot, { recursive: true })
  const tempDir = fs.mkdtempSync(path.join(tempRoot, 'u4-jianying-'))
  const zipPath = path.join(tempDir, 'draft.zip')

  try {
    const output = fs.createWriteStream(zipPath)
    const archive = new ZipArchive({ zlib: { level: 6 } })
    await new Promise<void>((resolve, reject) => {
      let settled = false
      const fail = (err: Error) => {
        if (settled) return
        settled = true
        archive.abort()
        output.destroy()
        reject(err)
      }
      archive.on('warning', fail)
      archive.on('error', fail)
      output.on('error', fail)
      output.on('close', () => {
        if (!settled) { settled = true; resolve() }
      })
      archive.pipe(output)
      archive.append(JSON.stringify(draft.json, null, 2), { name: `${draft.draftName}/${draft.jsonName}` })
      archive.append(JSON.stringify(draft.meta, null, 2), { name: `${draft.draftName}/draft_meta_info.json` })
      for (const companion of draft.companions) {
        archive.append(companion.content, { name: `${draft.draftName}/${companion.name}` })
      }
      for (const asset of draft.assets) {
        archive.file(asset.abs, { name: `${draft.draftName}/assets/${asset.name}` })
      }
      archive.finalize().catch(fail)
    })
    const size = fs.statSync(zipPath).size
    if (!size) throw new Error('草稿 ZIP 为空')
    return { zipPath, tempDir, zipName: draft.zipName, size }
  } catch (err) {
    cleanupJianyingZip(tempDir)
    throw err
  }
}

export function cleanupJianyingZip(tempDir: string): void {
  try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch { /* 清理失败不覆盖原始响应 */ }
}
