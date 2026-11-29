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
 * Hono 服务入口
 * 组装顺序：CORS → 请求体上限 → 请求日志 → onError；/api/v1 子应用再叠 auth + audit。
 * 静态素材走自定义分类解析；前端产物按 SPA fallback 兜底；启动时拉起任务恢复与看门狗。
 */
import 'dotenv/config'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { cors } from 'hono/cors'
import { bodyLimit } from 'hono/body-limit'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

import dramas from './routes/dramas.js'
import dramasAssets from './routes/dramas-assets.js'
import episodes from './routes/episodes.js'
import episodesEdit from './routes/episodes-edit.js'
import episodesDub from './routes/episodes-dub.js'
import episodesOverseas from './routes/episodes-overseas.js'
import voices from './routes/voices.js'
import storyboards from './routes/storyboards.js'
import scenes from './routes/scenes.js'
import characters from './routes/characters.js'
import tasks from './routes/tasks.js'
import upload from './routes/upload.js'
import aiConfigs, { aiProviders } from './routes/aiConfigs.js'
import stylePresets from './routes/stylePresets.js'
import prompts from './routes/prompts.js'
import agent from './routes/agent.js'
import agentChat from './routes/agent-chat.js'
import merge from './routes/merge.js'
import skills from './routes/skills.js'
import props from './routes/props.js'
import assetLibrary from './routes/assets.js'
import novels from './routes/novels.js'
import novelSplitTemplates from './routes/novel-split-templates.js'
import production from './routes/production.js'
import productionBatch from './routes/production-batch.js'
import costs from './routes/costs.js'
import estimate from './routes/estimate.js'
import userModelPrices from './routes/user-model-prices.js'
import admin from './routes/admin/index.js'
import auth from './routes/auth.js'
import workspaces from './routes/workspaces.js'
import workspaceUsage from './routes/workspace-usage.js'
import workspaceMembers from './routes/workspace-members.js'
import workspaceInvites from './routes/workspace-invites.js'
import projectGrants from './routes/project-grants.js'
import media from './routes/media.js'
import { mediaResponseMiddleware } from './services/media-response.js'
import { requestLogger, errorHandler } from './middleware/logger.js'
import { authMiddleware } from './middleware/auth.js'
import { auditMiddleware } from './middleware/audit.js'
import { resumeInterruptedTasks } from './services/generation.js'
import { resumeRunningBatches } from './services/production-batch.js'
import { startAssetWatchdog } from './services/asset-watchdog.js'
import { startTaskRecoveryWatchdog } from './services/task-recovery-watchdog.js'
import { resolveStaticFile, isOfficialStaticPath } from './utils/storage.js'
import { applyFileResponseSecurity } from './utils/file-response-security.js'
import { workspacesEnabled } from './utils/workspace-scope.js'
import openV1 from './routes/open/v1/index.js'
import openApiKeys from './routes/open-api-keys.js'
import playground from './routes/playground.js'
import { assertOpenApiSecrets, isOpenApiEnabled } from './services/open-api-config.js'
import { recoverPendingOpenJobs } from './services/open-api-jobs.js'
import { startOpenJobSyncWorker } from './services/open-api-sync.js'
import { startOpenJobCallbackWorker } from './services/open-api-callbacks.js'
import { pool } from './db/index.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '../..')

const app = new Hono()

// 请求体上限：普通 JSON 接口 10MB，上传/长文本端点单独放宽
// 上传类与 nginx client_max_body_size 100m 对齐（参考视频 50MB、批量导入最多 20 部小说）
const BODY_LIMIT_DEFAULT = 10 * 1024 * 1024
const BODY_LIMIT_TEXT = 32 * 1024 * 1024
const BODY_LIMIT_UPLOAD = 100 * 1024 * 1024

/** 文件上传入口：multipart 边界开销会让“恰好 10MB 的文件”超出 10MB 上限 */
const UPLOAD_PATH = /^\/api\/v1\/(?:upload\/|novels\/upload$|production-batch\/upload$)/
/** 小说正文回写（PUT /novels/:id）：正文允许至 10MB，JSON 转义后体积略胀，需留余量 */
const TEXT_PATH = /^\/api\/v1\/novels(?:\/|$)/

/** 超限回包沿用项目统一 JSON 形状，前端/日志采集都能直接识别 */
const bodyTooLarge = (c: Context) =>
  c.json({ code: 413, message: '请求体过大，已拒绝处理' }, 413)

const defaultBodyLimit = bodyLimit({ maxSize: BODY_LIMIT_DEFAULT, onError: bodyTooLarge })
const textBodyLimit = bodyLimit({ maxSize: BODY_LIMIT_TEXT, onError: bodyTooLarge })
const uploadBodyLimit = bodyLimit({ maxSize: BODY_LIMIT_UPLOAD, onError: bodyTooLarge })

/** 按路径选上限：上传 > 小说正文 > 全局默认 */
function pickBodyLimit(path: string) {
  if (UPLOAD_PATH.test(path)) return uploadBodyLimit
  if (TEXT_PATH.test(path)) return textBodyLimit
  return defaultBodyLimit
}

// 开发期 Nuxt dev server 与生产同域来源都放行；生产通过 CORS_ORIGINS 精确配置。
const corsOrigins = (process.env.CORS_ORIGINS || 'http://localhost:3013,http://localhost:5679,http://127.0.0.1:5679')
  .split(',').map(origin => origin.trim()).filter(Boolean)
app.use('*', cors({ origin: corsOrigins, credentials: true }))
// 体积上限必须排在 requestLogger 之前：否则超限请求会先被日志中间件
// clone() + text() 全量缓冲进内存（未鉴权即可发起的内存放大 DoS）
app.use('*', (c, next) => pickBodyLimit(c.req.path)(c, next))
app.use('*', requestLogger)
// 错误兜底必须走 onError 钩子而不是中间件：api 子应用内抛出的异常
// 不会向上传播到父应用中间件，父子两层各自挂 onError 才能都接住
app.onError(errorHandler)

// 健康检查（探活/部署脚本用，无需鉴权）
app.get('/api/v1/health', (c) => c.json({ status: 'ok', timestamp: new Date().toISOString() }))
// 就绪检查：数据库不可用时返回 503，供容器与负载均衡判定。
app.get('/api/v1/health/ready', async (c) => {
  try {
    await pool.query('SELECT 1')
    return c.json({ status: 'ready', timestamp: new Date().toISOString() })
  } catch {
    return c.json({ status: 'unavailable', timestamp: new Date().toISOString() }, 503)
  }
})

// 业务 API 子应用：先鉴权再审计
const api = new Hono()
api.onError(errorHandler)
api.use('*', authMiddleware)
api.use('*', auditMiddleware)
api.use('*', mediaResponseMiddleware)
api.route('/auth', auth)
api.route('/workspaces/usage', workspaceUsage)
api.route('/workspaces', workspaces)
api.route('/workspaces/members', workspaceMembers)
api.route('/workspaces/invites', workspaceInvites)
// 素材与项目授权子路由必须先注册：/dramas/:id/grants 要抢在项目门面通配前匹配
api.route('/dramas', projectGrants)
// 素材子路由必须先注册：/dramas/:id/assets-status 这类具体路径要抢在门面 /dramas/:id 通配前匹配
api.route('/dramas', dramasAssets)
api.route('/dramas', dramas)
api.route('/episodes', episodesEdit)
api.route('/episodes', episodesOverseas)
api.route('/episodes', episodes)
api.route('/episodes', episodesDub)
api.route('/voices', voices)
api.route('/storyboards', storyboards)
api.route('/scenes', scenes)
api.route('/characters', characters)
api.route('/tasks', tasks)
api.route('/upload', upload)
api.route('/ai-configs', aiConfigs)
api.route('/ai-providers', aiProviders)
api.route('/style-presets', stylePresets)
api.route('/prompts', prompts)
api.route('/agent', agent)
// U1 对话式创作入口（SSE 会话 + 确认闸门），鉴权/审计继承 api 全局中间件
api.route('/agent-chat', agentChat)
api.route('/merge', merge)
api.route('/skills', skills)
api.route('/props', props)
// U2 三层主体资产库（列表/主体/造型/版本）
api.route('/assets', assetLibrary)
api.route('/novels', novels)
api.route('/novel-split-templates', novelSplitTemplates)
api.route('/production', production)
api.route('/production-batch', productionBatch)
api.route('/costs', costs)
api.route('/estimate', estimate)
api.route('/model-prices', userModelPrices)
api.route('/admin', admin)
api.route('/open-api', openApiKeys)
api.route('/playground', playground)

// 签名媒体入口必须挂在业务 API 之前，避免被 JWT 中间件拦截（img/video 无法携带 Authorization）
app.route('/api/v1/media', media)
app.route('/api/v1', api)
app.route('/open/v1', openV1)

// 静态素材分发：工作室启用时仅公开 official allowlist；私有媒体统一走签名内容入口。
// 关闭工作室时保留旧个人链路与 immutable 长缓存；Range/206 供视频 preload 使用。
app.get('/static/*', async (c) => {
  if (workspacesEnabled() && !isOfficialStaticPath(c.req.path)) return c.notFound()
  const resolved = resolveStaticFile(c.req.path)
  if (!resolved) return c.notFound()
  const { abs } = resolved
  const contentType = applyFileResponseSecurity(c, resolved.contentType)
  let size: number
  try {
    size = (await fs.promises.stat(abs)).size
  } catch {
    return c.notFound()
  }
  c.header('Content-Type', contentType)
  c.header('Cache-Control', 'public, max-age=31536000, immutable')
  c.header('Accept-Ranges', 'bytes')

  const m = /^bytes=(\d*)-(\d*)$/.exec(c.req.header('Range') || '')
  if (m && (m[1] || m[2])) {
    let start = 0
    let end = size - 1
    if (m[1]) {
      start = Number(m[1])
      if (m[2]) end = Math.min(Number(m[2]), size - 1)
    } else {
      start = Math.max(0, size - Number(m[2])) // 后缀区间 bytes=-N
    }
    if (start > end || start >= size) {
      c.header('Content-Range', `bytes */${size}`)
      return c.body(null, 416)
    }
    c.header('Content-Range', `bytes ${start}-${end}/${size}`)
    c.header('Content-Length', String(end - start + 1))
    return c.body(fs.createReadStream(abs, { start, end }) as any, 206)
  }
  c.header('Content-Length', String(size))
  return c.body(fs.createReadStream(abs) as any)
})

// 前端生产构建产物（Nuxt static）：
// "/" 精确回 index.html（预渲染页，SSR 数据里带 path="/")；
// 其余路径回 200.html 做 SPA fallback（serverRendered=false，无 path 字段），
// 避免水合时 SSR path 与地址栏不符把用户弹回首页
const distPath = path.join(projectRoot, 'frontend', 'dist')
// SPA 壳页必须每次协商校验（no-cache + ETag 304）：构建换 chunk 哈希后，
// 浏览器若沿用缓存旧 HTML 会去拉已删除的旧 chunk，导致懒加载面板 404 空白
const revalidateShell = (p: string, c: any) => {
  if (/\.html$/.test(p)) c.header('Cache-Control', 'no-cache')
}
app.use('*', serveStatic({ root: distPath, onFound: revalidateShell }))
app.get('/', serveStatic({ root: distPath, path: 'index.html', onFound: revalidateShell }))
app.get('*', serveStatic({ root: distPath, path: '200.html', onFound: revalidateShell }))

const port = Number(process.env.PORT || 5679)
console.log(`🚀 Drama Mill TS server on http://localhost:${port}`)

// 内存里的执行/轮询线程随进程死掉，但任务状态都在库里：
// 启动时把 processing 任务捞回来（有上游 task_id 的续轮询，没有的重跑），提交不因重启作废。
// DISABLE_TASK_RESUME=true 会跳过下面全部恢复与看门狗——云端额度冻结期用，防止重启续跑烧额度
if (/^(1|true|yes)$/i.test(process.env.DISABLE_TASK_RESUME || '')) {
  console.warn('[startup] DISABLE_TASK_RESUME=true：跳过任务恢复/批次续跑/资产巡检/失败重提看门狗')
} else {
  resumeInterruptedTasks().catch(err => console.error('恢复中断任务失败:', err?.message))
  // 批量生产编排落库持久化：重启前 running 的批次断点续跑（各环节幂等）
  resumeRunningBatches().catch(err => console.error('恢复批量生产失败:', err?.message))
  // 资产图片巡检：周期性为生产中/中断项目缺图的资产补提图片任务（默认 20 分钟一轮）
  startAssetWatchdog()
  // 失败自动恢复：超时视频任务判死 + 失败任务自动重提（默认 5 分钟一轮）
  startTaskRecoveryWatchdog()
}

if (isOpenApiEnabled()) assertOpenApiSecrets()
const resumeDisabled = /^(1|true|yes)$/i.test(process.env.DISABLE_TASK_RESUME || '')
if (resumeDisabled) {
  startOpenJobSyncWorker()
  startOpenJobCallbackWorker()
} else {
  void recoverPendingOpenJobs().catch(err => console.error('恢复开放作业失败:', err?.message)).finally(() => {
    startOpenJobSyncWorker()
    startOpenJobCallbackWorker()
  })
}

serve({ fetch: app.fetch, port })
