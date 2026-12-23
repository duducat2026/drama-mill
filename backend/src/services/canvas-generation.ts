/*
 * Drama Mill — AI 短剧生成平台
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */
import { createHash } from 'node:crypto'
import { and, eq, isNull, or } from 'drizzle-orm'
import { db, schema } from '../db/index.js'
import { now } from '../utils/response.js'
import { CanvasError, canvasNotFound, invalidCanvas, revisionConflict } from './canvas-errors.js'
import type { CanvasBindingRow } from './canvas-dto.js'
import { ownsCanvas } from './canvas-service.js'
import {
  effectiveNodePrompt, stableStringify, validateCanvasGraph, type CanvasGraph, type CanvasNode,
} from './canvas-validation.js'
import { getOpenJob, submitOpenJob } from './open-api-jobs.js'
import { OpenApiError } from './open-api-errors.js'
import { businessRequestHash, normalizeOpenApiRequest } from './open-api-validation.js'
import type { OpenApiPrincipal, OpenJobKind } from './open-api-types.js'
import type { OpenJobRow } from './open-api-dto.js'

interface GenerateInput {
  expectedRevision: number
  clientToken: string
  precheckToken: string
}

interface Claim {
  kind: OpenJobKind
  raw: Record<string, unknown>
  requestHash: string
  inputHash: string
  replayJobId?: string
}

function objectBody(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) invalidCanvas('请求体必须为 JSON 对象')
  return raw as Record<string, unknown>
}

function expectedRevision(value: unknown): number {
  if (!Number.isInteger(value) || Number(value) < 1) invalidCanvas('expected_revision 无效')
  return Number(value)
}

function clientToken(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(value)) invalidCanvas('client_token 无效')
  return value
}

function precheckToken(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 4096) invalidCanvas('precheck_token 无效')
  return value
}

function jobScope(principal: OpenApiPrincipal) {
  if (principal.workspaceId == null) return isNull(schema.openJobs.workspaceId)
  return principal.workspaceType === 'personal'
    ? or(eq(schema.openJobs.workspaceId, principal.workspaceId), isNull(schema.openJobs.workspaceId))!
    : eq(schema.openJobs.workspaceId, principal.workspaceId)
}

function bindingScope(principal: OpenApiPrincipal) {
  if (principal.workspaceId == null) return isNull(schema.canvasNodeBindings.workspaceId)
  return principal.workspaceType === 'personal'
    ? or(eq(schema.canvasNodeBindings.workspaceId, principal.workspaceId), isNull(schema.canvasNodeBindings.workspaceId))!
    : eq(schema.canvasNodeBindings.workspaceId, principal.workspaceId)
}

function graphOf(row: { graphJson: string }): CanvasGraph {
  try { return validateCanvasGraph(JSON.parse(row.graphJson)) }
  catch { throw new CanvasError(500, 'CANVAS_CORRUPTED', '画布草稿损坏') }
}

function generationNode(graph: CanvasGraph, nodeId: string): CanvasNode {
  const node = graph.nodes.find(item => item.id === nodeId)
  if (!node || node.type === 'text') invalidCanvas('生成节点不存在')
  return node
}

// 展示专有参数（官方示例 example_*、本地素材 source_url）不参与生成请求，与前端 normalizedNodeParams 白名单口径一致
function generationParams(params: Record<string, unknown> | undefined) {
  return Object.fromEntries(Object.entries(params || {}).filter(([key]) => key !== 'source_url' && !key.startsWith('example_')))
}

function requestFor(canvasId: string, graph: CanvasGraph, node: CanvasNode, input: GenerateInput) {
  const kind = node.type as OpenJobKind
  const raw = {
    ...generationParams(node.params),
    prompt: effectiveNodePrompt(graph, node),
    model: node.model || undefined,
    client_token: input.clientToken,
    precheck_token: input.precheckToken,
    user_data: { canvas_id: canvasId, node_id: node.id, version: input.expectedRevision },
  }
  const normalized = normalizeOpenApiRequest(kind, raw)
  const requestHash = businessRequestHash(normalized)
  const inputHash = createHash('sha256').update(stableStringify({
    prompt: normalized.prompt, model: normalized.model || null, params: normalized.params,
  })).digest('hex')
  return { kind, raw, requestHash, inputHash }
}

async function findJobByToken(principal: OpenApiPrincipal, token: string): Promise<OpenJobRow | undefined> {
  const [job] = await db.select().from(schema.openJobs).where(and(
    eq(schema.openJobs.userId, principal.userId),
    eq(schema.openJobs.source, 'playground'),
    isNull(schema.openJobs.apiKeyId),
    jobScope(principal),
    eq(schema.openJobs.clientToken, token),
  )).limit(1)
  return job
}

async function activeBinding(principal: OpenApiPrincipal, binding: CanvasBindingRow | undefined) {
  if (!binding?.jobId) return false
  const [job] = await db.select({ status: schema.openJobs.status }).from(schema.openJobs)
    .where(eq(schema.openJobs.jobId, binding.jobId)).limit(1)
  return !!job && ['queued', 'dispatching', 'running'].includes(job.status)
}

async function claimBinding(principal: OpenApiPrincipal, canvasId: string, nodeId: string, raw: unknown): Promise<Claim> {
  const body = objectBody(raw)
  const input: GenerateInput = {
    expectedRevision: expectedRevision(body.expected_revision),
    clientToken: clientToken(body.client_token),
    precheckToken: precheckToken(body.precheck_token),
  }
  return db.transaction(async tx => {
    const [user] = await tx.select({ id: schema.users.id }).from(schema.users)
      .where(eq(schema.users.id, principal.userId)).for('update')
    if (!user) throw new OpenApiError('UNAUTHORIZED', '用户不存在', 401)
    const [canvas] = await tx.select().from(schema.canvasDocuments)
      .where(eq(schema.canvasDocuments.id, canvasId)).limit(1).for('update')
    if (!ownsCanvas(canvas, principal)) canvasNotFound()
    if (canvas.revision !== input.expectedRevision) revisionConflict()
    const graph = graphOf(canvas)
    const node = generationNode(graph, nodeId)
    const request = requestFor(canvasId, graph, node, input)
    const [current] = await tx.select().from(schema.canvasNodeBindings).where(and(
      eq(schema.canvasNodeBindings.canvasId, canvasId), eq(schema.canvasNodeBindings.nodeId, nodeId),
    )).limit(1)
    const [tokenOwner] = await tx.select().from(schema.canvasNodeBindings).where(and(
      eq(schema.canvasNodeBindings.userId, principal.userId), bindingScope(principal),
      eq(schema.canvasNodeBindings.clientToken, input.clientToken),
    )).limit(1)
    if (tokenOwner && (tokenOwner.canvasId !== canvasId || tokenOwner.nodeId !== nodeId)) {
      throw new CanvasError(409, 'TOKEN_CONFLICT', 'client_token 已用于其他节点')
    }
    if (current?.clientToken === input.clientToken) {
      if (current.requestHash && current.requestHash !== request.requestHash) {
        throw new CanvasError(409, 'TOKEN_CONFLICT', 'client_token 已用于不同请求')
      }
      if (current.jobId) return { ...request, replayJobId: current.jobId }
    } else if (current && await activeBinding(principal, current)) {
      throw new CanvasError(409, 'NODE_BUSY', '当前节点仍有生成任务运行')
    }
    const timestamp = now()
    const values = {
      canvasId, nodeId, userId: principal.userId, workspaceId: principal.workspaceId,
      clientToken: input.clientToken, jobId: null, requestHash: request.requestHash,
      inputHash: request.inputHash, submissionState: 'pending', errorCode: null,
      createdAt: current?.createdAt || timestamp, updatedAt: timestamp, reconciledAt: null,
    }
    await tx.insert(schema.canvasNodeBindings).values(values).onDuplicateKeyUpdate({ set: {
      clientToken: values.clientToken, jobId: null, requestHash: values.requestHash,
      inputHash: values.inputHash, submissionState: 'pending', errorCode: null,
      updatedAt: timestamp, reconciledAt: null,
    } })
    return request
  })
}

async function markSubmitted(canvasId: string, nodeId: string, token: string, jobId: string, requestHash: string) {
  await db.update(schema.canvasNodeBindings).set({
    jobId, requestHash, submissionState: 'submitted', errorCode: null, updatedAt: now(), reconciledAt: now(),
  }).where(and(
    eq(schema.canvasNodeBindings.canvasId, canvasId), eq(schema.canvasNodeBindings.nodeId, nodeId),
    eq(schema.canvasNodeBindings.clientToken, token),
  ))
}

export async function generateCanvasNode(principal: OpenApiPrincipal, canvasId: string, nodeId: string, raw: unknown) {
  const claim = await claimBinding(principal, canvasId, nodeId, raw)
  if (claim.replayJobId) return getOpenJob(principal, claim.replayJobId)
  try {
    const job = await submitOpenJob(principal, claim.kind, claim.raw)
    await markSubmitted(canvasId, nodeId, (claim.raw.client_token as string), job.job_id, claim.requestHash)
    return job
  } catch (err) {
    const existing = await findJobByToken(principal, claim.raw.client_token as string)
    if (existing && (!claim.requestHash || existing.requestHash === claim.requestHash)) {
      await markSubmitted(canvasId, nodeId, existing.clientToken, existing.jobId, claim.requestHash)
      return getOpenJob(principal, existing.jobId)
    }
    await db.update(schema.canvasNodeBindings).set({
      submissionState: 'failed', errorCode: err instanceof OpenApiError ? err.code : 'SUBMIT_FAILED', updatedAt: now(),
    }).where(and(
      eq(schema.canvasNodeBindings.canvasId, canvasId), eq(schema.canvasNodeBindings.nodeId, nodeId),
      eq(schema.canvasNodeBindings.clientToken, claim.raw.client_token as string),
    ))
    throw err
  }
}

export async function reconcileCanvasNode(principal: OpenApiPrincipal, canvasId: string, nodeId: string, raw: unknown) {
  const token = clientToken(objectBody(raw).client_token)
  const canvas = await db.select().from(schema.canvasDocuments).where(eq(schema.canvasDocuments.id, canvasId)).limit(1)
  if (!ownsCanvas(canvas[0], principal)) canvasNotFound()
  generationNode(graphOf(canvas[0]), nodeId)
  const [binding] = await db.select().from(schema.canvasNodeBindings).where(and(
    eq(schema.canvasNodeBindings.canvasId, canvasId), eq(schema.canvasNodeBindings.nodeId, nodeId),
    eq(schema.canvasNodeBindings.clientToken, token),
  )).limit(1)
  if (!binding) canvasNotFound()
  if (binding.jobId) return { found: true, job: await getOpenJob(principal, binding.jobId) }
  const job = await findJobByToken(principal, token)
  if (!job) return { found: false, submission_state: binding.submissionState }
  if (binding.requestHash && binding.requestHash !== job.requestHash) {
    throw new CanvasError(409, 'TOKEN_CONFLICT', 'client_token 已用于不同请求')
  }
  await markSubmitted(canvasId, nodeId, token, job.jobId, job.requestHash)
  return { found: true, job: await getOpenJob(principal, job.jobId) }
}
