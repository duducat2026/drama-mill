import { api } from './core'
import type { OpenJob } from './openApi'
import type {
  CanvasBinding, CanvasDetail, CanvasGenerateInput, CanvasGraph, CanvasListResult, CanvasReconcileResult,
} from '~/types/canvas'

const base = '/canvas/canvases'

export const canvasAPI = {
  list: (params: { page?: number; pageSize?: number; keyword?: string } = {}) =>
    api.get<CanvasListResult>(`${base}?page=${params.page || 1}&page_size=${params.pageSize || 20}&keyword=${encodeURIComponent(params.keyword || '')}`),
  create: (title: string, graph?: CanvasGraph) => api.post<CanvasDetail>(base, { title, ...(graph ? { graph } : {}) }),
  // 官方教程幂等初始化：已有自己的副本则原样返回，不重复创建
  openTutorial: (title: string, graph: CanvasGraph) => api.post<CanvasDetail>(`${base}/tutorial`, { title, graph }),
  get: (id: string) => api.get<CanvasDetail>(`${base}/${encodeURIComponent(id)}`),
  save: (id: string, expectedRevision: number, graph: CanvasGraph) =>
    api.put<CanvasDetail>(`${base}/${encodeURIComponent(id)}`, { expected_revision: expectedRevision, graph }),
  rename: (id: string, expectedRevision: number, title: string) =>
    api.patch<CanvasDetail>(`${base}/${encodeURIComponent(id)}`, { expected_revision: expectedRevision, title }),
  remove: (id: string, expectedRevision: number) =>
    api.del<{ deleted: boolean }>(`${base}/${encodeURIComponent(id)}?expected_revision=${expectedRevision}`),
  generate: (id: string, nodeId: string, input: CanvasGenerateInput) =>
    api.post<OpenJob>(`${base}/${encodeURIComponent(id)}/nodes/${encodeURIComponent(nodeId)}/generate`, input),
  reconcile: (id: string, nodeId: string, clientToken: string) =>
    api.post<CanvasReconcileResult>(`${base}/${encodeURIComponent(id)}/nodes/${encodeURIComponent(nodeId)}/reconcile`, {
      client_token: clientToken,
    }),
  reversePrompt: (id: string, nodeId: string) =>
    api.post<{ prompt: string }>(`${base}/${encodeURIComponent(id)}/nodes/${encodeURIComponent(nodeId)}/reverse-prompt`, {}),
  bindings: (detail: CanvasDetail): CanvasBinding[] => detail.bindings || [],
}
