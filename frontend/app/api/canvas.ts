import { api } from './core'
import type { OpenJob } from './openApi'
import type {
  CanvasBinding, CanvasDetail, CanvasGenerateInput, CanvasGraph, CanvasReconcileResult, CanvasSummary,
} from '~/types/canvas'

const base = '/canvas/canvases'

export const canvasAPI = {
  list: (limit = 50) => api.get<CanvasSummary[]>(`${base}?limit=${limit}`),
  create: (title: string, graph?: CanvasGraph) => api.post<CanvasDetail>(base, { title, ...(graph ? { graph } : {}) }),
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
  bindings: (detail: CanvasDetail): CanvasBinding[] => detail.bindings || [],
}
