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

// 阿里云百炼 Token Plan（token-plan.cn-beijing.maas.aliyuncs.com）接入 — 行为 + 结构测试
// 个人版开放文本/图片/视频：图片仅同步多模态端点（异步 text2image 实测回 InvalidParameter url error），
// 视频 happywan 全能参考单次 2-45 秒（wan3.0-video 2-30 秒，happyhorse 保留兼容）
// 端点契约来自官方文档与实测：文本 /compatible-mode/v1/chat/completions（OpenAI 兼容），
// 视频 /api/v1/services/aigc/video-generation/video-synthesis + X-DashScope-Async，轮询 /api/v1/tasks/{id}
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readAiConfigRouteSources } from './helpers/aiconfig-route-sources.mjs'
import { readGenerationSources } from './helpers/generation-sources.mjs'
import { readFailureDetailSources } from './helpers/failure-detail-sources.mjs'

const { TokenPlanImageAdapter, TokenPlanVideoAdapter, tokenPlanRoot } =
  await import('../src/services/adapters/token-plan.js')
const { getImageAdapter, getVideoAdapter } = await import('../src/services/adapters/registry.js')

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

const SITE = 'https://token-plan.cn-beijing.maas.aliyuncs.com'
// 文档给的 Base URL 是文本用的那条，用户往往两类配置都粘它——归一后视频仍要落到站点根
const COMPAT = `${SITE}/compatible-mode/v1`
const cfg = { provider: 'token-plan', baseUrl: SITE, apiKey: 'sk-sp-test', model: 'wan3.0-video', models: [] }

const vidAdapter = new TokenPlanVideoAdapter()

test('站点根归一：剥掉文本用的 /compatible-mode/v1 与 /api/v1，避免拼出双前缀 404', () => {
  assert.equal(tokenPlanRoot(SITE), SITE)
  assert.equal(tokenPlanRoot(`${SITE}/`), SITE)
  assert.equal(tokenPlanRoot(COMPAT), SITE)
  assert.equal(tokenPlanRoot(`${SITE}/api/v1`), SITE)
  // 视频适配器拿到的是文本 Base URL 也照样拼对
  const req = vidAdapter.buildGenerateRequest({ ...cfg, baseUrl: COMPAT }, { model: 'wan3.0-video', prompt: 'p' })
  assert.equal(req.url, `${SITE}/api/v1/services/aigc/video-generation/video-synthesis`)
})

test('套餐图片回归：TokenPlanImageAdapter 同步多模态端点 + 站点根归一，异步试探关闭', async () => {
  const mod = await import('../src/services/adapters/token-plan.js')
  assert.equal(typeof mod.TokenPlanImageAdapter, 'function')
  assert.equal(typeof mod.TokenPlanVideoAdapter, 'function')
  assert.equal(typeof mod.tokenPlanRoot, 'function')
  assert.equal(mod.tokenPlanRoot(COMPAT), SITE)
  const imgAdapter = new TokenPlanImageAdapter()
  assert.equal(imgAdapter.provider, 'token-plan')
  // 拿到文本 Base URL 也照样拼对同步多模态端点
  const req = imgAdapter.buildGenerateRequest({ ...cfg, baseUrl: COMPAT, model: 'wan2.7-image' }, { model: 'wan2.7-image', prompt: 'p' })
  assert.equal(req.url, `${SITE}/api/v1/services/aigc/multimodal-generation/generation`)
  assert.equal(req.headers['X-DashScope-Async'], undefined)
  assert.equal(imgAdapter.buildPollRequest({ ...cfg, baseUrl: COMPAT }, 'tp-img-1').url, `${SITE}/api/v1/tasks/tp-img-1`)
  // 异步 text2image 实测回 InvalidParameter url error（非 403，父类降级不会捕获），必须关闭试探
  const src = read('src/services/adapters/token-plan.ts')
  assert.match(src, /protected override supportsAsyncImage\(\): boolean \{\n\s*return false\n\s*\}/)
})

test('happywan 全能参考：单次 2-45 秒钳制，21:9/4K 参数面，水印关闭', () => {
  const hw = vidAdapter.buildGenerateRequest({ ...cfg, model: 'happywan' }, {
    model: 'happywan', prompt: '小猫缓缓转头', aspectRatio: '21:9', resolution: '2K', duration: 45,
    firstFrameUrl: 'https://cdn/first.png', referenceImageUrls: '["https://cdn/ref.png"]',
    negativePrompt: '模糊', generateAudio: true,
  })
  assert.equal(hw.url, `${SITE}/api/v1/services/aigc/video-generation/video-synthesis`)
  assert.equal(hw.headers['X-DashScope-Async'], 'enable')
  assert.deepEqual(hw.body.input.media, [
    { type: 'first_frame', url: 'https://cdn/first.png' },
    { type: 'reference_image', url: 'https://cdn/ref.png' },
  ])
  assert.equal(hw.body.input.negative_prompt, '模糊')
  assert.equal(hw.body.parameters.duration, 45)
  assert.equal(hw.body.parameters.ratio, '21:9')
  assert.equal(hw.body.parameters.resolution, '4K')
  assert.equal(hw.body.parameters.audio, true)
  assert.equal(hw.body.parameters.watermark, false)
  // 分镜时长透传：区间内原样保留；超上限钳到 45，低于下限钳到 2（不再被 15/30 秒截断）
  const dur = (d) => vidAdapter.buildGenerateRequest({ ...cfg, model: 'happywan' }, { model: 'happywan', prompt: 'p', duration: d }).body.parameters.duration
  assert.equal(dur(20), 20)
  assert.equal(dur(60), 45)
  assert.equal(dur(1), 2)
  // 非法 ratio/resolution 回退；symbol/ 前缀（网关形态）同样命中 happywan 分支
  const fallback = vidAdapter.buildGenerateRequest(cfg, { model: 'qwen/happywan', prompt: 'p', aspectRatio: '77:88', resolution: '999p' })
  assert.equal(fallback.body.parameters.ratio, '16:9')
  assert.equal(fallback.body.parameters.resolution, '720P')
  assert.equal(fallback.body.parameters.duration, 5)
  // 纯 media 无提示词也可提交（全能参考）；两者都没有才拒
  const mediaOnly = vidAdapter.buildGenerateRequest(cfg, { model: 'happywan', prompt: '', firstFrameUrl: 'https://cdn/f.png' })
  assert.deepEqual(mediaOnly.body.input.media, [{ type: 'first_frame', url: 'https://cdn/f.png' }])
  assert.throws(() => vidAdapter.buildGenerateRequest(cfg, { model: 'happywan', prompt: '' }), /提示词或媒体素材/)
})

test('token-plan 视频：wan3.0 走 media/ratio/resolution/audio，happyhorse 按后缀裁剪素材', () => {
  const wan3 = vidAdapter.buildGenerateRequest({ ...cfg, model: 'wan3.0-video' }, {
    model: 'wan3.0-video', prompt: '小猫缓缓转头', aspectRatio: '16:9', resolution: '720p', duration: 5,
    firstFrameUrl: 'https://cdn/first.png',
  })
  assert.equal(wan3.url, `${SITE}/api/v1/services/aigc/video-generation/video-synthesis`)
  assert.equal(wan3.headers['X-DashScope-Async'], 'enable')
  assert.deepEqual(wan3.body.input.media, [{ type: 'first_frame', url: 'https://cdn/first.png' }])
  assert.equal(wan3.body.parameters.resolution, '720P')
  assert.equal(wan3.body.parameters.ratio, '16:9')
  assert.equal(wan3.body.parameters.duration, 5)
  assert.equal(wan3.body.parameters.audio, true)

  // t2v/i2v/r2v 素材要求互斥：t2v 不传 media，i2v 只吃首帧且无 ratio，r2v 只吃参考图
  assert.equal(vidAdapter.buildGenerateRequest({ ...cfg, model: 'happyhorse-1.1-t2v' }, { model: 'happyhorse-1.1-t2v', prompt: 'p' }).body.input.media, undefined)
  const i2v = vidAdapter.buildGenerateRequest({ ...cfg, model: 'happyhorse-1.1-i2v' }, {
    model: 'happyhorse-1.1-i2v', prompt: 'p', firstFrameUrl: 'https://cdn/first.png', duration: 5,
  })
  assert.deepEqual(i2v.body.input.media, [{ type: 'first_frame', url: 'https://cdn/first.png' }])
  assert.equal(i2v.body.parameters.ratio, undefined)
  assert.equal(i2v.body.parameters.watermark, false)
  // happyhorse 时长下限 3 秒，2 秒请求要钳到 3
  assert.equal(vidAdapter.buildGenerateRequest({ ...cfg, model: 'happyhorse-1.1-t2v' }, { model: 'happyhorse-1.1-t2v', prompt: 'p', duration: 2 }).body.parameters.duration, 3)
  assert.throws(() => vidAdapter.buildGenerateRequest({ ...cfg, model: 'happyhorse-1.1-i2v' }, { model: 'happyhorse-1.1-i2v', prompt: 'p' }), /首帧图/)
  assert.equal(vidAdapter.buildPollRequest(cfg, 'tp-abc123').url, `${SITE}/api/v1/tasks/tp-abc123`)
})

test('白名单/文本端点/注册表：文本、图片与视频均认 token-plan', () => {
  const ai = read('src/services/ai-config-shared.ts')
  assert.match(ai, /text: \[[^\]]*'token-plan'/)
  assert.match(ai, /video: \[[^\]]*'token-plan'/)
  // 个人版图片已开放（同步多模态端点）：图片白名单必须含 token-plan
  assert.match(ai, /image: \[[^\]]*'token-plan'/)
  // 文本端点补 /compatible-mode/v1（填站点根也自动补全，已含则不重复叠加）
  assert.match(ai, /if \(provider === 'token-plan'\) return joinProviderUrl\(config\.baseUrl, '\/compatible-mode\/v1', ''\)/)
  const registry = read('src/services/adapters/registry.ts')
  assert.match(registry, /'token-plan': new TokenPlanVideoAdapter\(\)/)
  assert.match(registry, /'token-plan': new TokenPlanImageAdapter\(\)/)
  assert.ok(getVideoAdapter('token-plan') instanceof TokenPlanVideoAdapter)
  assert.equal(getVideoAdapter('token-plan').provider, 'token-plan')
  assert.ok(getImageAdapter('token-plan') instanceof TokenPlanImageAdapter)
  assert.equal(getImageAdapter('token-plan').provider, 'token-plan')
})

test('连通探针：文本 GET /compatible-mode/v1/models、图片/视频空体打站点根 /api/v1', () => {
  const route = readAiConfigRouteSources(root)
  assert.match(route, /if \(p === 'dashscope' \|\| p === 'token-plan'\)/)
  assert.match(route, /const textBase = p === 'token-plan' \? joinProviderUrl\(baseUrl, '\/compatible-mode\/v1', ''\) : baseUrl/)
  assert.match(route, /const apiBase = p === 'token-plan' \? tokenPlanRoot\(baseUrl\) : baseUrl/)
  assert.match(route, /url: joinProviderUrl\(textBase, '', '\/models'\)/)
  assert.match(route, /url: joinProviderUrl\(apiBase, '\/api\/v1', '\/services\/aigc\/video-generation\/video-synthesis'\)/)
  assert.match(route, /url: joinProviderUrl\(apiBase, '\/api\/v1', '\/services\/aigc\/multimodal-generation\/generation'\)/)
  assert.match(route, /import \{ tokenPlanRoot \} from '\.\.\/services\/adapters\/token-plan\.js'/)
})

test('视频选模只做素材兼容过滤；水位闸门不对套餐生效（无中央在途查询接口）', () => {
  const gen = readGenerationSources(root)
  assert.match(gen, /const MEDIA_FILTER_ONLY_PROVIDERS = \['model-router', 'token-plan'\]/)
  assert.match(gen, /if \(config\.provider !== 'dashscope' \|\| UPSTREAM_VIDEO_PENDING_WATERMARK <= 0\) return/)
})

test('失败诊断给出套餐 Key / Base URL 隔离提示，图片端点同步多模态说明', () => {
  const detail = readFailureDetailSources(root)
  assert.match(detail, /if \(p === 'token-plan'\)/)
  assert.match(detail, /套餐 Key 以 sk-sp- 开头/)
  assert.match(detail, /404 Model not exist/)
  assert.match(detail, /图片走 \{站点根\}\/api\/v1\/services\/aigc\/multimodal-generation/)
})
