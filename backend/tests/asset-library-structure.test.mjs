/*
 * U2 三层主体资产库 + U8 工作室作用域结构测试
 * 锁定：三层 unionAll、项目授权下推、主体工作室隔离、官方只读、引用不复制、
 * source_asset_id 注入点、turnaround 四帧枚举、路由薄壳挂载。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('library list is a three-layer unionAll with scope conditions pushed to SQL', () => {
  const svc = read('src/services/subject-assets.ts')
  assert.match(svc, /\.unionAll\(/)
  assert.match(svc, /scope === 'project'/)
  assert.match(svc, /scope === 'official'/)
  // 主体层按当前工作室隔离；关闭工作室时保留个人兼容语义
  assert.match(svc, /const subjectCond = \(table: any\) => workspacesEnabled\(\)/)
  assert.match(svc, /eq\(table\.workspaceId, actor\.workspace\.id\)/)
  assert.match(svc, /eq\(table\.userId, actor\.user\.id\)/)
  // 项目层只查当前 actor 可见项目；无授权项目时 SQL 直接 1 = 0
  assert.match(svc, /await visibleDramaIds\(actor\)/)
  assert.match(svc, /inArray\(table\.dramaId, \[\.\.\.projectIds\]\)/)
  assert.match(svc, /const projectCond[\s\S]*?: sql`1 = 0`/)
  assert.match(svc, /isNull\(table\.dramaId\), isNull\(table\.userId\), eq\(table\.origin, 'official'\)/)
  // 回收站 = deleted_at 反转过滤；排序分页交给 MySQL
  assert.match(svc, /query\.trash \? isNotNull\(table\.deletedAt\) : isNull\(table\.deletedAt\)/)
  assert.match(svc, /orderBy\(sql`created_at DESC, id DESC`\)\.limit/)
})

test('import creates reference rows and must not copy image files', () => {
  const svc = read('src/services/subject-assets.ts')
  assert.match(svc, /dramaAssetRefs/)
  assert.match(svc, /onDuplicateKeyUpdate/)
  // 引用不复制：服务层不得出现任何文件复制原语
  assert.doesNotMatch(svc, /copyFile|createWriteStream|fs\.cp/)
})

test('subject guards isolate workspaces and keep official subjects read-only', () => {
  const svc = read('src/services/subject-assets.ts')
  // 项目行对主体端点不可见
  assert.match(svc, /row\.dramaId != null \|\| \(!includeDeleted && row\.deletedAt\)\) throw new OwnershipError\(404/)
  // 官方主体全局可读、不可编辑
  assert.match(svc, /row\.userId == null && row\.origin === 'official'/)
  assert.match(svc, /if \(capability === 'edit'\) throw new OwnershipError\(403, '官方主体不可编辑'\)/)
  // 私有主体跨工作室 404；member 只能编辑自己创建的主体
  assert.match(svc, /row\.workspaceId !== actor\.workspace\.id\) throw new OwnershipError\(404/)
  assert.match(svc, /capability === 'edit' && !isWorkspaceManager\(actor\.workspace\.role\) && row\.userId !== actor\.user\.id/)
  // 彻底删除仅限回收站中的可管理主体
  assert.match(svc, /只能彻底删除回收站中的可管理主体/)
})

test('drama_id nullable widening and U2 columns migrate idempotently', () => {
  const mig = read('src/db/migrations-columns.ts')
  assert.match(mig, /for \(const table of \['characters', 'scenes', 'props'\]\)/)
  assert.match(mig, /ensureColumnNullable\(pool, table, 'drama_id', 'INT'\)/)
  for (const col of ['user_id', 'is_public', 'origin', 'official_key', 'folder', 'voice_id', 'biography']) {
    assert.match(mig, new RegExp(`ensureColumn\\(pool, table, '${col}'`))
  }
  assert.match(mig, /idx_\$\{table\}_owner/, 'owner index per table')
  assert.match(mig, /uk_\$\{table\}_official/, 'official unique key per table')
})

test('source_asset_id reference injection lives in asset-images service', () => {
  const svc = read('src/services/asset-images.ts')
  assert.match(svc, /sourceAssetId\?: number/)
  assert.match(svc, /export async function resolveSubjectReferenceImages/)
  assert.match(svc, /resolveSubjectReferenceImages\(opts\.sourceAssetId\)/)
  // turnaround 帧跳过 finalPrompt，去重守卫按帧隔离
  assert.match(svc, /findActiveImageTask\('characterId', id, opts\.frameType\)/)
  assert.match(svc, /isTurnaroundFrame\(opts\.frameType\)/)
  assert.match(svc, /export async function queueCharacterTurnaround/)
})

test('U2-S4: generate-image routes pass source_asset_id through workspace subject guard', () => {
  const svc = read('src/services/subject-assets.ts')
  // 守门函数复用主体工作室鉴权（官方只读；私有主体按工作室可见）
  assert.match(svc, /export async function resolveSourceSubjectId\(type: AssetType, raw: unknown, actor: ProjectActor\)/)
  assert.match(svc, /await getSubjectForActor\(type, id, actor\)/)
  for (const [route, type] of [['characters', 'character'], ['scenes', 'scene'], ['props', 'prop']]) {
    const src = read(`src/routes/${route}.ts`)
    assert.match(src, new RegExp(`resolveSourceSubjectId\\('${type}', body\\.source_asset_id, actor\\)`), `${route} 透传 source_asset_id`)
  }
  // 角色路由额外透传三视图帧型
  assert.match(read('src/routes/characters.ts'), /frameType: typeof body\.frame_type === 'string'/)
})

test('turnaround frames enumerate front/side/back/closeup with consistency anchor', () => {
  const ta = read('src/utils/turnaround-prompts.ts')
  assert.match(ta, /export const TURNAROUND_FRAMES = \['front', 'side', 'back', 'closeup'\]/)
  assert.match(ta, /exact same character as reference image/)
  assert.match(ta, /no text, no watermark, no logo/)
})

test('assets routes: thin shell mounts subject/styles/versions; api mounts /assets', () => {
  const shell = read('src/routes/assets.ts')
  assert.match(shell, /import subjectRoutes from '\.\/assets-subject\.js'/)
  assert.match(shell, /import styleRoutes from '\.\/assets-styles\.js'/)
  assert.match(shell, /import versionRoutes from '\.\/assets-versions\.js'/)
  const index = read('src/index.ts')
  assert.match(index, /api\.route\('\/assets', assetLibrary\)/)
  const admin = read('src/routes/admin/index.ts')
  assert.match(admin, /app\.route\('\/', officialAssetsRoutes\)/)
})

test('executor attaches plan.assets after batch start without rolling back the batch', () => {
  const exec = read('src/services/director-executor.ts')
  assert.match(exec, /assets\?: \{ type\?: string; asset_id\?: number \}\[\]/)
  assert.match(exec, /await attachPlanAssets\(plan, actor, dramaId\)/)
  assert.match(exec, /await getSubjectForActor\(type, assetId, actor\)/)
  assert.match(exec, /await importToDrama\(actor, dramaId, type, assetId\)/)
  // 增强项失败不中断：逐条 try/catch 记日志
  assert.match(exec, /主体引用失败/)
  assert.match(exec, /queueCharacterTurnaround\(copyId, null, \{ sourceAssetId: assetId, userId: actor\.user\.id \}\)/)
})
