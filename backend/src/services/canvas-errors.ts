/*
 * Drama Mill — AI 短剧生成平台
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */
export class CanvasError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message)
  }
}

export function canvasErrorResponse(c: any, err: unknown) {
  if (err instanceof CanvasError) {
    return c.json({ code: err.status, error_code: err.code, message: err.message, details: err.details }, err.status)
  }
  throw err
}

export function invalidCanvas(message: string, details?: unknown): never {
  throw new CanvasError(422, 'INVALID_CANVAS', message, details)
}

export function canvasNotFound(): never {
  throw new CanvasError(404, 'CANVAS_NOT_FOUND', '画布不存在')
}

export function revisionConflict(): never {
  throw new CanvasError(409, 'REVISION_CONFLICT', '画布已在其他页面更新，请刷新后重试')
}
