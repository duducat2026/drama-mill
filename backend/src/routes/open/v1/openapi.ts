/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

const errorResponse = {
  description: '统一错误响应',
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
}

const outputSchema = {
  type: 'object',
  required: ['output_id', 'kind', 'mime_type', 'size_bytes', 'sha256', 'content_url'],
  properties: {
    output_id: { type: 'string' },
    kind: { type: 'string', enum: ['image', 'video'] },
    mime_type: { type: 'string' },
    size_bytes: { type: 'integer', minimum: 1 },
    sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    content_url: { type: 'string', description: '需使用同一 API Key 鉴权的相对地址' },
    created_at: { type: 'string', format: 'date-time' },
  },
}

const jobSchema = {
  type: 'object',
  required: ['job_id', 'status', 'kind', 'client_token', 'outputs', 'created_at'],
  properties: {
    job_id: { type: 'string' },
    status: { type: 'string', enum: ['queued', 'running', 'succeeded', 'failed'] },
    kind: { type: 'string', enum: ['image', 'video'] },
    client_token: { type: 'string' },
    user_data: {},
    provider: { type: ['string', 'null'] },
    model: { type: ['string', 'null'] },
    error: {
      type: ['object', 'null'],
      properties: { code: { type: 'string' }, message: { type: 'string' } },
    },
    outputs: { type: 'array', items: { $ref: '#/components/schemas/Output' } },
    usage: {
      type: ['object', 'null'],
      description: '实际记账汇总；usage_records 尚未写入时为 null',
      properties: {
        amount: { type: 'number' }, currency: { const: 'CNY' }, price_missing: { type: 'boolean' },
      },
    },
    created_at: { type: 'string', format: 'date-time' },
    updated_at: { type: 'string', format: 'date-time' },
    completed_at: { type: ['string', 'null'], format: 'date-time' },
  },
}

const commonProperties = {
  client_token: { type: 'string', minLength: 8, maxLength: 128, pattern: '^[A-Za-z0-9._:-]+$' },
  model: { type: 'string', maxLength: 256 },
  prompt: { type: 'string', minLength: 1, maxLength: 8000 },
  user_data: { description: '任意 JSON 值，序列化后不超过 4KB' },
  notify_address: { type: 'string', format: 'uri', description: 'HTTPS 443 回调地址，主机必须命中服务端允许清单' },
  precheck_token: { type: 'string', description: '可选，绑定规范化请求、用户和 Key，5 分钟有效' },
}

const imageSubmit = {
  type: 'object', additionalProperties: false,
  required: ['client_token', 'prompt'],
  properties: {
    ...commonProperties,
    size: { type: 'string', pattern: '^\\d{2,5}x\\d{2,5}$', default: '1920x1080' },
    reference_images: { type: 'array', maxItems: 10, items: { type: 'string', format: 'uri' } },
  },
}

const videoSubmit = {
  type: 'object', additionalProperties: false,
  required: ['client_token', 'prompt'],
  properties: {
    ...commonProperties,
    duration: { type: 'integer', minimum: 1, maximum: 30, default: 5 },
    aspect_ratio: { type: 'string', enum: ['16:9', '9:16', '1:1', '4:3', '3:4'], default: '16:9' },
    resolution: { type: 'string', enum: ['480p', '720p', '1080p', '2K'], default: '720p' },
    generate_audio: { type: 'boolean', default: true },
    image_url: { type: 'string', format: 'uri' },
    first_frame_url: { type: 'string', format: 'uri' },
    last_frame_url: { type: 'string', format: 'uri' },
    reference_image_urls: { type: 'array', maxItems: 10, items: { type: 'string', format: 'uri' } },
    reference_video_urls: { type: 'array', maxItems: 10, items: { type: 'string', format: 'uri' } },
    reference_audio_urls: { type: 'array', maxItems: 10, items: { type: 'string', format: 'uri' } },
  },
}

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Drama Mill Open API',
    version: '1.0.0',
    description: '异步图片/视频生成 API。回调签名头为 X-DramaMill-Event-Id、X-DramaMill-Timestamp、X-DramaMill-Signature: v1=<hex>；签名覆盖 timestamp + "." + raw_body。',
  },
  servers: [{ url: '/open/v1' }],
  security: [{ ApiKeyAuth: [] }],
  paths: {
    '/jobs/precheck': {
      post: {
        operationId: 'precheckJob', summary: '校验参数、模型、配额与费用', tags: ['Jobs'],
        requestBody: { required: true, content: { 'application/json': { schema: {
          type: 'object', additionalProperties: false, required: ['kind', 'prompt'],
          properties: { kind: { type: 'string', enum: ['image', 'video'] }, ...commonProperties,
            size: imageSubmit.properties.size, reference_images: imageSubmit.properties.reference_images,
            duration: videoSubmit.properties.duration, aspect_ratio: videoSubmit.properties.aspect_ratio,
            resolution: videoSubmit.properties.resolution, generate_audio: videoSubmit.properties.generate_audio,
            image_url: videoSubmit.properties.image_url, first_frame_url: videoSubmit.properties.first_frame_url,
            last_frame_url: videoSubmit.properties.last_frame_url,
            reference_image_urls: videoSubmit.properties.reference_image_urls,
            reference_video_urls: videoSubmit.properties.reference_video_urls,
            reference_audio_urls: videoSubmit.properties.reference_audio_urls,
          },
        } } } },
        responses: {
          '200': { description: '预检查结果', content: { 'application/json': { schema: {
            type: 'object', required: ['valid', 'request_hash', 'precheck_token', 'expires_at', 'resolved', 'estimate'],
            properties: { valid: { const: true }, request_hash: { type: 'string' }, precheck_token: { type: 'string' },
              expires_at: { type: 'string', format: 'date-time' }, resolved: { type: 'object' },
              estimate: { type: 'object' }, warnings: { type: 'array', items: { type: 'string' } } },
          } } } },
          '400': errorResponse, '401': errorResponse, '403': errorResponse, '409': errorResponse, '429': errorResponse,
        },
      },
    },
    '/jobs/images': {
      post: {
        operationId: 'submitImageJob', summary: '提交图片生成作业', tags: ['Jobs'],
        requestBody: { required: true, content: { 'application/json': { schema: imageSubmit } } },
        responses: { '202': { description: '作业已接受', content: { 'application/json': { schema: { $ref: '#/components/schemas/Job' } } } },
          '400': errorResponse, '401': errorResponse, '403': errorResponse, '409': errorResponse, '429': errorResponse },
      },
    },
    '/jobs/videos': {
      post: {
        operationId: 'submitVideoJob', summary: '提交视频生成作业', tags: ['Jobs'],
        requestBody: { required: true, content: { 'application/json': { schema: videoSubmit } } },
        responses: { '202': { description: '作业已接受', content: { 'application/json': { schema: { $ref: '#/components/schemas/Job' } } } },
          '400': errorResponse, '401': errorResponse, '403': errorResponse, '409': errorResponse, '429': errorResponse },
      },
    },
    '/jobs/{job_id}': {
      get: {
        operationId: 'getJob', summary: '查询作业状态与产物元数据', tags: ['Jobs'],
        parameters: [{ name: 'job_id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: '作业', content: { 'application/json': { schema: { $ref: '#/components/schemas/Job' } } } },
          '401': errorResponse, '403': errorResponse, '404': errorResponse, '429': errorResponse },
      },
    },
    '/jobs/{job_id}/outputs/{output_id}/content': {
      get: {
        operationId: 'readOutputContent', summary: '鉴权读取产物字节，支持 Range', tags: ['Outputs'],
        parameters: [
          { name: 'job_id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'output_id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'Range', in: 'header', required: false, schema: { type: 'string', example: 'bytes=0-1023' } },
        ],
        responses: {
          '200': { description: '产物内容', headers: { 'Cache-Control': { schema: { const: 'private, no-store' } } },
            content: { 'image/*': { schema: { type: 'string', format: 'binary' } }, 'video/*': { schema: { type: 'string', format: 'binary' } } } },
          '206': { description: '范围内容' }, '401': errorResponse, '403': errorResponse, '404': errorResponse, '416': errorResponse, '429': errorResponse,
        },
      },
    },
  },
  components: {
    securitySchemes: { ApiKeyAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'dm_...' } },
    schemas: {
      Job: jobSchema,
      Output: outputSchema,
      Error: { type: 'object', required: ['request_id', 'error'], properties: {
        request_id: { type: 'string' }, error: { type: 'object', required: ['code', 'message'],
          properties: { code: { type: 'string' }, message: { type: 'string' }, details: {} } },
      } },
    },
  },
}
