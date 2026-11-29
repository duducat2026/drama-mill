import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

/**
 * U1 结构锁定：director Agent 注册链与只读工具面。
 * 核心不变量：Agent 结构性无写库能力——写库只存在于确认闸门后的 executor。
 */

test('director is a registered agent type with fallback prompt and disk override', () => {
  const defaults = read('src/agents/prompts-defaults.ts')
  assert.match(defaults, /director: \{\s*name: '创作导演'/)
  // plan 围栏块契约与必调估成本纪律都在兜底指令里
  assert.match(defaults, /estimate_series_cost/)
  assert.match(defaults, /\\`\\`\\`plan/)
  // validAgentTypes 由 DEFAULT_PROMPTS 键派生 → director 自动进注册表与 Mastra
  assert.match(defaults, /export const validAgentTypes = Object\.keys\(DEFAULT_PROMPTS\)/)
  // 磁盘提示词存在（结构对齐 extractor.md：frontmatter + 正文）
  const disk = read('workspace/prompts/director.md')
  assert.match(disk, /^---\nname: 创作导演\nmodel: ""\n---/)
})

test('director mounts the read-only tool surface and its skill prefix', () => {
  const agents = read('src/agents/index.ts')
  assert.match(agents, /import \{ directorTools \} from '\.\/tools\/director-tools\.js'/)
  assert.match(agents, /director: directorTools,/)
  const skills = read('src/agents/skills.ts')
  assert.match(skills, /director: \['director'\],/)
})

test('director tools expose exactly the seven read tools, no write capability anywhere', () => {
  const tools = read('src/agents/tools/director-tools.ts')
  const ids = [...tools.matchAll(/id: '([a-z_]+)'/g)].map(m => m[1])
  assert.deepEqual(ids.sort(), [
    'estimate_series_cost', 'find_drama_by_title', 'list_my_novels',
    'list_official_assets', 'list_split_templates', 'list_style_presets', 'list_subject_assets',
  ])
  // 结构性禁令：工具文件不存在任何写库原语
  assert.doesNotMatch(tools, /db\.insert\(/)
  assert.doesNotMatch(tools, /db\.update\(/)
  assert.doesNotMatch(tools, /db\.delete\(/)
  // 每个工具先绑会话用户，杜绝无主查询
  const executes = tools.split(/execute: async/).length - 1
  const guards = tools.split('requireUserId(context)').length - 1
  assert.equal(guards, executes, 'every tool execute must requireUserId first')
  // 分卷记录不得进入小说候选（预拆分的 -NN 尾号卷非整本）
  assert.match(tools, /!\/-\\d\{1,3\}\$\/\.test/)
  // U2 主体查询：只读主体行（drama_id IS NULL），官方层强制 user_id IS NULL + origin 判定
  assert.match(tools, /isNull\(table\.dramaId\)/)
  assert.match(tools, /isNull\(table\.userId\), eq\(table\.origin, 'official'\)/)
})

test('cost estimate tool is the only money path in the tool surface', () => {
  const tools = read('src/agents/tools/director-tools.ts')
  assert.match(tools, /import \{ estimateVideoBatch \} from '\.\.\/\.\.\/services\/cost-estimate\.js'/)
  assert.match(tools, /estimateVideoBatch\(\{[^}]*userId,?\s*\}\)/s)
  // 参数硬夹逼：集数/镜头数/单镜秒数不可越界放大预估
  assert.match(tools, /Math\.min\(100, Math\.max\(1, Math\.floor\(input\.episodes\)\)\)/)
  assert.match(tools, /Math\.min\(50, Math\.max\(1, Math\.floor\(input\.shots_per_episode \?\? 12\)\)\)/)
})

test('request context carries session identity and relaxes episode/drama to optional', () => {
  const ctx = read('src/agents/context.ts')
  assert.match(ctx, /episodeId\?: number/)
  assert.match(ctx, /dramaId\?: number/)
  assert.match(ctx, /sessionId\?: number/)
  assert.match(ctx, /export function getSessionId/)
})

test('executor is the single write path: novels+dramas insert aligned to existing routes, then batch', () => {
  const exec = read('src/services/director-executor.ts')
  assert.match(exec, /db\.insert\(schema\.dramas\)/)
  assert.match(exec, /db\.insert\(schema\.novels\)/)
  assert.match(exec, /createBatch\(/)
  assert.match(exec, /startBatch\(batchId, userId\)/)
  assert.match(exec, /queueCharacterTurnaround\([^\n]+userId: actor\.user\.id/)
  // 附件白名单：仅 uploads 目录 + 小说扩展名 + 10MB；路径穿越直接拒绝
  assert.match(exec, /附件只能来自 uploads 目录|uploads 目录/)
  assert.match(exec, /rel\.includes\('\.\.'\)/)
  assert.match(exec, /NOVEL_EXT\.has\(ext\)/)
  // plan 动作白名单：只认 create_series
  assert.match(exec, /plan\.action !== 'create_series'/)
  // 已拆分小说用于 create_series 时必须重置拆分态，新项目自有剧集
  assert.match(exec, /splitStatus: 'uploaded'/)
})
