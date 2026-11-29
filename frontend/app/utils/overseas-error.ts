const ERROR_KEYS: Record<string, string> = {
  SOURCE_SUBTITLES_NOT_READY: 'overseas.errors.SOURCE_SUBTITLES_NOT_READY',
  SAME_LANGUAGE: 'overseas.errors.SAME_LANGUAGE',
  INVALID_LANGUAGE: 'overseas.errors.INVALID_LANGUAGE',
  TASK_ALREADY_RUNNING: 'overseas.errors.TASK_ALREADY_RUNNING',
  TASK_NOT_FOUND: 'overseas.errors.TASK_NOT_FOUND',
  TRANSLATION_STALE: 'overseas.errors.TRANSLATION_STALE',
  TRANSLATION_INCOMPLETE: 'overseas.errors.TRANSLATION_INCOMPLETE',
  AUDIO_STALE: 'overseas.errors.AUDIO_STALE',
  AUDIO_DURATION_MISMATCH: 'overseas.errors.AUDIO_DURATION_MISMATCH',
  INVALID_REMAKE_CONFIG: 'overseas.errors.INVALID_REMAKE_CONFIG',
  FRAME_EXTRACTION_FAILED: 'overseas.errors.FRAME_EXTRACTION_FAILED',
  COST_CONFIRMATION_REQUIRED: 'overseas.errors.COST_CONFIRMATION_REQUIRED',
  ESTIMATE_CHANGED: 'overseas.errors.ESTIMATE_CHANGED',
  EXPECTED_VIDEO_CHANGED: 'overseas.errors.EXPECTED_VIDEO_CHANGED',
  VOICE_NOT_FOUND: 'overseas.errors.VOICE_NOT_FOUND',
}

type Translate = (key: string, named?: Record<string, unknown>) => string

export function overseasErrorMessage(error: unknown, t: Translate, fallback = ''): string {
  const value = error as { error_code?: string; code?: string; message?: string } | null
  const code = value?.error_code || value?.code
  if (code && ERROR_KEYS[code]) return t(ERROR_KEYS[code])
  return value?.message || fallback
}

export function isOverseasError(error: unknown, code: string): boolean {
  const value = error as { error_code?: string; code?: string } | null
  return value?.error_code === code || value?.code === code
}
