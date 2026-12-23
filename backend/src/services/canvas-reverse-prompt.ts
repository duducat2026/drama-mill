/*
 * Drama Mill — AI 短剧生成平台
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */

/**
 * 画布图片节点反推提示词（对齐万镜一刻「反推提示词」）：
 * 图源优先本地素材 params.source_url，其次回退节点绑定的生成产物落盘文件；
 * 归一化为 base64 后走文本模型 OpenAI 兼容视觉链路，返回可直接驱动文生图的提示词。
 * 结果由前端回填为新文本节点（图片节点无入边时自动连线，便于改词后重新生成）。
 */
import { and, eq } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { withTextSlot } from '../utils/rate-config.js'
import { getTextConfig } from './ai.js'
import { CanvasError, canvasNotFound, invalidCanvas } from './canvas-errors.js'
import { ownsCanvas } from './canvas-service.js'
import { validateCanvasGraph, type CanvasGraph, type CanvasNode } from './canvas-validation.js'
import { normalizeReferenceImages } from './generation-refs.js'
import { assertLocalReferenceOwnership } from './reference-ownership.js'
import type { OpenApiPrincipal } from './open-api-types.js'

const REVERSE_SYSTEM = '你是图片提示词反推助手。观察图片，输出一段可直接驱动文生图模型的中文提示词：'
  + '概括主体、场景、构图、光影、色彩与风格细节，不添加画面中不存在的元素，不输出解释、编号或前后缀。只输出提示词本身。'

function graphOf(row: { graphJson: string }): CanvasGraph {
  try { return validateCanvasGraph(JSON.parse(row.graphJson)) }
  catch { throw new CanvasError(500, 'CANVAS_CORRUPTED', '画布草稿损坏') }
}

function imageNode(graph: CanvasGraph, nodeId: string): CanvasNode {
  const node = graph.nodes.find(item => item.id === nodeId)
  if (!node || node.type !== 'image') invalidCanvas('反推提示词仅支持图片节点')
  return node
}

/** 产物回退：节点绑定 → playground 作业 → 产物落盘路径（归属经绑定与作业双重校验） */
async function boundOutputPath(principal: OpenApiPrincipal, canvasId: string, nodeId: string): Promise<string> {
  const [binding] = await db.select({ jobId: schema.canvasNodeBindings.jobId }).from(schema.canvasNodeBindings)
    .where(and(eq(schema.canvasNodeBindings.canvasId, canvasId), eq(schema.canvasNodeBindings.nodeId, nodeId))).limit(1)
  if (!binding?.jobId) return ''
  const [job] = await db.select({ id: schema.openJobs.id }).from(schema.openJobs).where(and(
    eq(schema.openJobs.jobId, binding.jobId),
    eq(schema.openJobs.userId, principal.userId),
    eq(schema.openJobs.source, 'playground'),
  )).limit(1)
  if (!job) return ''
  const [output] = await db.select({ localPath: schema.openOutputs.localPath }).from(schema.openOutputs)
    .where(and(eq(schema.openOutputs.jobId, job.id), eq(schema.openOutputs.kind, 'image'))).limit(1)
  return output?.localPath || ''
}

async function resolveImageSource(principal: OpenApiPrincipal, canvasId: string, node: CanvasNode): Promise<string> {
  const sourceUrl = typeof node.params?.source_url === 'string' ? node.params.source_url.trim() : ''
  if (sourceUrl) {
    // 本地 static 素材复核租户归属；HTTPS/dataURL 直通（与生成参考同一闸门）
    await assertLocalReferenceOwnership(principal, { image_url: sourceUrl })
    return sourceUrl
  }
  return boundOutputPath(principal, canvasId, node.id)
}

/** OpenAI 兼容 chat/completions 视觉直连（与镜头扩写同一链路策略；文本并发受 TEXT_AI 闸门约束） */
async function runVisionCall(dataUrl: string, userId: number, workspaceId: number | null): Promise<string> {
  let config
  try {
    config = await getTextConfig(userId, workspaceId)
  } catch (err) {
    throw new CanvasError(409, 'TEXT_CALL_UNAVAILABLE', (err as Error).message)
  }
  const url = `${(config.baseUrl || '').replace(/\/+$/, '')}/chat/completions`
  const resp = await withTextSlot(() => fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: config.model,
      messages: [
        { role: 'system', content: REVERSE_SYSTEM },
        { role: 'user', content: [
          { type: 'image_url', image_url: { url: dataUrl } },
          { type: 'text', text: '请反推这张图片的生成提示词。' },
        ] },
      ],
      temperature: config.temperature ?? 0.7,
      max_tokens: 1024,
    }),
    signal: AbortSignal.timeout(90_000),
  }))
  if (!resp.ok) {
    const detail = await resp.text().catch(() => '')
    throw new CanvasError(502, 'REVERSE_FAILED',
      `文本服务 ${resp.status}：请确认当前文本模型支持图片理解（视觉）。${detail.slice(0, 200)}`)
  }
  const data = await resp.json() as any
  const prompt = (data?.choices?.[0]?.message?.content || '').toString().trim()
  if (!prompt) throw new CanvasError(502, 'REVERSE_FAILED', '模型未返回提示词内容，请重试或更换支持图片理解的文本模型')
  return prompt.slice(0, 8000)
}

export async function reverseCanvasImagePrompt(principal: OpenApiPrincipal, canvasId: string, nodeId: string) {
  const [canvas] = await db.select().from(schema.canvasDocuments).where(eq(schema.canvasDocuments.id, canvasId)).limit(1)
  if (!ownsCanvas(canvas, principal)) canvasNotFound()
  const node = imageNode(graphOf(canvas), nodeId)
  const source = await resolveImageSource(principal, canvasId, node)
  if (!source) throw new CanvasError(409, 'IMAGE_NOT_READY', '图片节点尚无可用图片：请先生成或上传本地素材')
  const [dataUrl] = await normalizeReferenceImages([source])
  if (!dataUrl) throw new CanvasError(422, 'IMAGE_UNREADABLE', '图片读取失败：请确认素材文件存在且为有效图片')
  return { prompt: await runVisionCall(dataUrl, principal.userId, principal.workspaceId) }
}