import { api } from './core'
import type { LanguageCode } from '~/utils/languages'

export type TranslationStatus = 'pending' | 'translating' | 'completed' | 'failed' | 'stale'
export type AudioStatus = 'pending' | 'running' | 'completed' | 'failed' | 'stale'
export type NonMediaStatus = 'processing' | 'completed' | 'failed'
export type RemakeMode = 'same_culture' | 'cross_culture'
export type RemakeReferenceMode = 'none' | 'current' | 'previous'

export interface TranslationRow {
  id: number | null
  source_subtitle_id: number
  source_lang: 'zh'
  target_lang: LanguageCode
  source_text: string
  source_hash: string
  text: string | null
  status: TranslationStatus
  translation_source: string | null
  error: string | null
  voice_id: string | null
  audio_path: string | null
  audio_duration_ms: number | null
  audio_text: string | null
  audio_status: AudioStatus
  audio_error: string | null
  translate_task_id: number | null
  audio_task_id: number | null
  updated_at: string | null
  storyboard_id: number
  seq: number
  speaker: string | null
  speaker_kind: string | null
  start_ms: number
  end_ms: number
}

export interface TranslationTask {
  id: number
  type: 'translate' | 'tts'
  status: NonMediaStatus
  error: string | null
  created_at: string
  updated_at: string
  completed_at: string | null
  total: number
  completed: number
  failed: number
  stale: number
}

export interface TranslationStartResult {
  started: boolean
  task_id: number | null
  skipped?: boolean
  status?: string
}

export interface TranslationStartInput {
  target_lang: LanguageCode
  config_id?: number
  overwrite?: boolean
  batch_size?: number
  translation_ids?: number[]
}

export interface TranslationSrt {
  srt: string
  filename: string
  path: string
  warnings: string[]
}

export interface RemakeShotConfig {
  storyboard_id: number
  reference_mode: RemakeReferenceMode
  frame_source_storyboard_id: number | null
  frame_path: string | null
  frame_percent: number
}

export interface RemakeConfig {
  version: 1
  target_lang: LanguageCode
  style_value: string
  remake_mode: RemakeMode
  localization: { wardrobe: boolean; hair: boolean; props: boolean }
  shots: RemakeShotConfig[]
}

export interface RemakeCostSnapshot {
  provider: string | null
  model: string
  count: number
  seconds: number
  user_price: number | null
  list_price: number | null
  missing: boolean
  billing_type: string | null
  threshold?: number
  over_threshold?: boolean
}

export interface RemakeEstimate extends RemakeCostSnapshot {
  shot_ids: number[]
  duration: number
}

export interface RemakeGenerateInput {
  storyboard_ids?: number[]
  config_id?: number
  model?: string
  duration?: number
  aspect_ratio?: '16:9' | '9:16' | '1:1' | '4:3' | '3:4'
  resolution?: '480p' | '720p' | '1080p' | '2K'
  confirmed?: boolean
  estimate?: RemakeCostSnapshot
}

export interface RemakeFrameResult {
  storyboard_id: number
  source_storyboard_id: number
  reference_mode: 'current' | 'previous'
  frame_path: string
  frame_percent: number
  duration_ms: number
  seek_ms: number
}

export interface RemakeTaskChild {
  id: number
  storyboard_id: number | null
  status: string
  provider: string | null
  model: string | null
  error_msg: string | null
  source_video_url: string | null
  source_video_model: string | null
  source_duration: number | null
  source_updated_at: string | null
  source_poster_path: string | null
  new_video_url: string | null
  new_poster_path: string | null
  current_video_url: string | null
  applied: boolean
  can_apply: boolean
  can_restore: boolean
  created_at: string
  updated_at: string
  completed_at: string | null
}

export interface RemakeTask {
  id: number
  status: NonMediaStatus | string
  provider: string | null
  model: string | null
  target_lang?: LanguageCode
  style_value?: string
  remake_mode?: RemakeMode
  shot_ids?: number[]
  child_task_ids?: number[]
  next_index?: number
  progress?: { completed: number; total: number }
  cost_snapshot?: RemakeCostSnapshot
  failures?: Array<{ storyboard_id: number; task_id: number | null; error: string }>
  summary?: { total: number; completed: number; failed: number } | null
  error_msg: string | null
  invalid_params?: boolean
  children: RemakeTaskChild[]
  created_at: string
  updated_at: string
  completed_at: string | null
}

export interface OverseasOverview {
  source_lang: 'zh'
  languages: LanguageCode[]
  source_subtitles: { total: number; completed: number; ready: boolean }
  translations: Record<LanguageCode, { total: number; completed: number; stale: number; audio_completed: number; audio_stale: number }>
  active_tasks: Array<{ id: number; type: 'translate' | 'tts' | 'remake'; status: string; created_at: string }>
  remake_config: RemakeConfig | null
}

export interface StylePresetItem {
  id: number
  name: string
  value: string
  prompt: string
  description: string | null
  region: string | null
  is_system: boolean
}

export const overseasAPI = {
  overview: (epId: number) => api.get<OverseasOverview>(`/episodes/${epId}/overseas/overview`),
  translations: (epId: number, targetLang: LanguageCode) => api.get<TranslationRow[]>(`/episodes/${epId}/overseas/translations?target_lang=${targetLang}`),
  startTranslation: (epId: number, input: TranslationStartInput) => api.post<TranslationStartResult>(`/episodes/${epId}/overseas/translations`, input),
  retryTranslation: (epId: number, input: TranslationStartInput) => api.post<TranslationStartResult>(`/episodes/${epId}/overseas/translations/retry`, input),
  updateTranslation: (epId: number, translationId: number, input: { text: string; expected_updated_at: string; expected_source_hash: string }) => api.put<TranslationRow>(`/episodes/${epId}/overseas/translations/${translationId}`, input),
  srt: (epId: number, targetLang: LanguageCode) => api.get<TranslationSrt>(`/episodes/${epId}/overseas/translations/${targetLang}/srt`),
  dub: (epId: number, targetLang: LanguageCode, input: { voice_id: string; translation_ids?: number[] }) => api.post<TranslationStartResult>(`/episodes/${epId}/overseas/translations/${targetLang}/dub`, input),
  translationTask: (epId: number, taskId: number) => api.get<TranslationTask>(`/episodes/${epId}/overseas/translations/tasks/${taskId}`),
  saveConfig: (epId: number, config: RemakeConfig) => api.put<RemakeConfig>(`/episodes/${epId}/overseas/config`, config),
  extractFrame: (epId: number, input: { storyboard_id: number; source_storyboard_id?: number; percent?: number }) => api.post<RemakeFrameResult>(`/episodes/${epId}/overseas/frames`, input),
  estimate: (epId: number, input: Omit<RemakeGenerateInput, 'confirmed' | 'estimate'>) => api.post<RemakeEstimate>(`/episodes/${epId}/overseas/remake/estimate`, input),
  generate: (epId: number, input: RemakeGenerateInput) => api.post<TranslationStartResult>(`/episodes/${epId}/overseas/remake/generate`, input),
  remakeTasks: (epId: number) => api.get<RemakeTask[]>(`/episodes/${epId}/overseas/remake/tasks`),
  apply: (epId: number, taskId: number, expectedVideoUrl: string) => api.post(`/episodes/${epId}/overseas/remake/tasks/${taskId}/apply`, { expected_video_url: expectedVideoUrl }),
  restore: (epId: number, taskId: number, expectedVideoUrl: string) => api.post(`/episodes/${epId}/overseas/remake/tasks/${taskId}/restore`, { expected_video_url: expectedVideoUrl }),
}
