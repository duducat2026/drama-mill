import { api } from './core'
import type { OpenJob, OpenJobKind, OpenJobRequest, OpenPrecheck } from './openApi'

export interface PlaygroundRequest extends OpenJobRequest {
  kind: OpenJobKind
}

export const playgroundAPI = {
  precheck: (input: PlaygroundRequest) => api.post<OpenPrecheck>('/playground/precheck', input),
  submit: (input: PlaygroundRequest) => api.post<OpenJob>('/playground/jobs', input),
  list: (limit = 50) => api.get<OpenJob[]>(`/playground/jobs?limit=${limit}`),
  get: (jobId: string) => api.get<OpenJob>(`/playground/jobs/${encodeURIComponent(jobId)}`),
}
