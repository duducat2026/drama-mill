import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  isWorkspaceManager,
  normalizeCapabilities,
  roleCanManageProjects,
} from '../src/utils/workspace-scope.ts'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

test('U8 role and capability helpers preserve view as the minimum grant', () => {
  assert.equal(isWorkspaceManager('owner'), true)
  assert.equal(isWorkspaceManager('admin'), true)
  assert.equal(isWorkspaceManager('member'), false)
  assert.equal(roleCanManageProjects('owner'), true)
  assert.equal(roleCanManageProjects('admin'), true)
  assert.equal(roleCanManageProjects('member'), false)
  assert.deepEqual(normalizeCapabilities({}), { can_view: true, can_edit: false, can_manage: false })
  assert.deepEqual(normalizeCapabilities({ can_edit: true }), { can_view: true, can_edit: true, can_manage: false })
  assert.deepEqual(normalizeCapabilities({ can_manage: true }), { can_view: true, can_edit: false, can_manage: true })
})

test('U8 project access combines workspace identity, live project and active member grants', () => {
  const svc = read('src/services/project-access.ts')
  assert.match(svc, /if \(!drama \|\| drama\.deletedAt\) throw new ProjectAccessError\(404/)
  assert.match(svc, /drama\.workspaceId !== workspace\.id\) throw new ProjectAccessError\(404/)
  assert.match(svc, /roleCanManageProjects\(workspace\.role\)\) return drama/)
  assert.match(svc, /eq\(schema\.projectGrants\.granteeUserId, actor\.user\.id\)/)
  assert.match(svc, /eq\(schema\.projectGrants\.workspaceId, workspace\.id\)/)
  assert.match(svc, /isNull\(schema\.projectGrants\.revokedAt\)/)
  assert.match(svc, /const allowed = canView && \(capability === 'view'/)
  assert.match(svc, /capability === 'edit' \? grant\?\.canEdit === true : grant\?\.canManage === true/)
})

test('U8 child resources inherit project capability and reject deleted or mixed-project rows', () => {
  const svc = read('src/services/project-access.ts')
  assert.match(svc, /findLiveEpisode[\s\S]*episode\.deletedAt\) throw new ProjectAccessError\(404/)
  assert.match(svc, /episode\.dramaId !== dramaId\)[\s\S]*episode 不属于该项目/)
  assert.match(svc, /getStoryboardForActor[\s\S]*row\.deletedAt\) throw new ProjectAccessError\(404/)
  assert.match(svc, /getProjectAssetForActor[\s\S]*row\.dramaId == null \|\| row\.deletedAt/)
  for (const route of ['characters', 'scenes', 'props']) {
    const src = read(`src/routes/${route}.ts`)
    assert.match(src, /assertEpisodeForActor\(actor, Number\(body\.episode_id\), \w+\.dramaId, 'edit'\)/)
    assert.match(src, /rows\.length !== new Set\(ids\)\.size \|\| rows\.some\(r => r\.deletedAt \|\| r\.dramaId !== ep\.dramaId\)/)
  }
})

test('U8 visible project lists never fall back to all rows when a member has no grants', () => {
  const svc = read('src/services/project-access.ts')
  assert.match(svc, /if \(!allowed\?\.size\) return new Set\(\)/)
  assert.match(svc, /conditions\.push\(inArray\(schema\.dramas\.id, \[\.\.\.allowed\]\)\)/)
  assert.match(svc, /export async function accessibleDramaIds/)
  assert.match(svc, /capability === 'manage' \? schema\.projectGrants\.canManage : capability === 'edit' \? schema\.projectGrants\.canEdit : schema\.projectGrants\.canView/)
  assert.match(svc, /eq\(schema\.projectGrants\.canView, true\)/)
})

test('U8 batch access requires every item to remain in the same authorized workspace project', () => {
  const svc = read('src/services/project-access.ts')
  assert.match(svc, /batch\.workspaceId !== actor\.workspace\.id\) return null/)
  assert.match(svc, /!drama \|\| drama\.deletedAt \|\| !novel \|\| novel\.deletedAt \|\| novel\.dramaId !== item\.dramaId\) return null/)
  assert.match(svc, /drama\.workspaceId !== actor\.workspace\.id \|\| novel\.workspaceId !== actor\.workspace\.id/)
  assert.match(svc, /if \(allowed !== null && !allowed\.has\(item\.dramaId\)\) return null/)
})

test('U8 project asset routes use project edit and persist both user and workspace ownership', () => {
  for (const [route, table, asset] of [
    ['characters', 'characters', 'character'],
    ['scenes', 'scenes', 'scene'],
    ['props', 'props', 'prop'],
  ]) {
    const src = read(`src/routes/${route}.ts`)
    assert.doesNotMatch(src, /get(?:Drama|Episode|Character|Scene|Prop)Owned\(/)
    assert.match(src, /getProjectForActor\(actor, dramaId, 'edit'\)/)
    assert.match(src, new RegExp(`workspaceId: actor\\.workspace\\?\\.id \\?\\? null`))
    assert.match(src, new RegExp(`getProjectAssetForActor\\('${asset}', id, projectActor\\(c\\), 'edit'\\)`))
    assert.match(src, new RegExp(`db\\.insert\\(schema\\.${table}\\)`))
  }
})

test('U8 styles and versions split subject authorization from project authorization', () => {
  for (const file of ['assets-styles.ts', 'assets-versions.ts']) {
    const src = read(`src/routes/${file}`)
    assert.match(src, /if \(!row \|\| row\.dramaId == null\) return getSubjectForActor\(type, id, actor, capability\)/)
    assert.match(src, /return getProjectAssetForActor\(type, id, actor, capability\)/)
    assert.match(src, /projectActor\(c\), 'edit'/)
  }
  assert.match(read('src/routes/assets-styles.ts'), /await resolveAsset\(type, toId\(c\.req\.param\('id'\)\), projectActor\(c\)\)/)
  assert.match(read('src/routes/assets-versions.ts'), /await assertAsset\(type, id, projectActor\(c\)\)/)
})

test('U8 storyboard, episode, production and merge routes separate view from edit', () => {
  const storyboards = read('src/routes/storyboards.ts')
  assert.doesNotMatch(storyboards, /getEpisodeOwned|getStoryboardOwned/)
  assert.match(storyboards, /assertEpisodeForActor\(projectActor\(c\), episodeId, undefined, 'edit'\)/)
  assert.equal((storyboards.match(/getStoryboardForActor\(projectActor\(c\), id, 'edit'\)/g) || []).length, 2)

  const episodes = read('src/routes/episodes.ts')
  assert.match(episodes, /getEpisodeFullForActor\(projectActor\(c\), id, 'view'\)/)
  assert.match(episodes, /getEpisodeForActor\(projectActor\(c\), episodeId, 'view'\)/)
  assert.match(episodes, /getEpisodeForActor\(projectActor\(c\), id, 'edit'\)/)

  const production = read('src/routes/production.ts')
  assert.match(production, /requireDrama\(c, 'view'\)/)
  assert.equal((production.match(/requireDrama\(c, 'edit'\)/g) || []).length, 3)

  const merge = read('src/routes/merge.ts')
  assert.equal((merge.match(/getEpisodeForActor\(projectActor\(c\), episodeId, 'view'\)/g) || []).length, 2)
  assert.equal((merge.match(/getEpisodeForActor\(projectActor\(c\), episodeId, 'edit'\)/g) || []).length, 2)
})

test('U8 task lists use live authorized projects and keep unattributed tasks private', () => {
  const tasks = read('src/routes/tasks-shared.ts')
  assert.match(tasks, /const dramaIds = await visibleDramaIds\(actor\)/)
  assert.doesNotMatch(tasks, /isNotNull\(schema\.sysTask\.dramaId\)/)
  assert.match(tasks, /eq\(schema\.sysTask\.workspaceId, actor\.workspace\.id\)/)
  assert.match(tasks, /and\(isNull\(schema\.sysTask\.dramaId\), eq\(schema\.sysTask\.userId, actor\.user\.id\)\)/)

  const queue = read('src/services/generation-queue.ts')
  assert.match(queue, /resolveWorkspaceAttribution\(fields\)/)
  assert.match(queue, /workspaceId: attribution\.workspaceId/)
  const tts = read('src/services/tts-generation.ts')
  assert.match(tts, /resolveWorkspaceAttribution\(\{ dramaId, userId: user\.id, workspaceId: user\.workspaceId \}\)/)
  assert.match(tts, /workspaceId: attribution\.workspaceId/)
  const nonmedia = read('src/services/nonmedia-task.ts')
  assert.match(nonmedia, /resolveWorkspaceAttribution\(input\)/)
  assert.match(nonmedia, /userId: input\.userId/)
  assert.match(nonmedia, /workspaceId: attribution\.workspaceId/)
})

test('U8 project grant inserts persist view/edit/manage with schema field names', () => {
  const svc = read('src/services/project-grants.ts')
  const insert = svc.match(/db\.insert\(schema\.projectGrants\)\.values\(\{[\s\S]*?\}\)\.onDuplicateKeyUpdate/)?.[0]
  assert.ok(insert)
  assert.match(insert, /canView: capabilities\.can_view/)
  assert.match(insert, /canEdit: capabilities\.can_edit/)
  assert.match(insert, /canManage: capabilities\.can_manage/)
  assert.doesNotMatch(insert, /can_view: capabilities\.can_view/)
  assert.doesNotMatch(insert, /can_edit: capabilities\.can_edit/)
  assert.doesNotMatch(insert, /can_manage: capabilities\.can_manage/)
})

test('U8 project lists publish batched view/edit/manage capabilities for permission-aware cards', () => {
  const svc = read('src/services/project-access.ts')
  assert.match(svc, /export async function projectAccessForDramas/)
  assert.match(svc, /new Map<number, ProjectAccessSummary>\(/)
  assert.match(svc, /can_edit: canView && grant\.canEdit === true/)
  assert.match(svc, /can_manage: canView && grant\.canManage === true/)
  const route = read('src/routes/dramas.ts')
  assert.match(route, /projectAccessForDramas\(projectActor\(c\), dramaIds\)/)
  assert.match(route, /access: access\.get\(drama\.id\)/)
})

test('U8 costs inherit task workspace and aggregate only live authorized projects', () => {
  const routes = read('src/routes/costs.ts')
  assert.match(routes, /getEpisodeForActor\(actor, episodeId, 'view'\)/)
  assert.match(routes, /const dramaIds = await visibleDramaIds\(actor\)/)
  assert.match(routes, /workspaceId: actor\.workspace!\.id, dramaId: resolvedDramaId, episodeId, limit/)
  assert.match(routes, /dramaIds, includeUnattributed: isWorkspaceManager\(actor\.workspace!\.role\)/)
  assert.doesNotMatch(routes, /accessibleDramaIds/)

  const cost = read('src/services/cost.ts')
  assert.equal((cost.match(/workspaceId: scope\.workspaceId/g) || []).length, 4)
  assert.match(cost, /if \(!ids\.length && !opts\.includeUnattributed\) return emptyAggregateResult\(\)/)
  assert.match(cost, /or\(projectCond, isNull\(schema\.usageRecords\.dramaId\)\)/)
  const helpers = read('src/services/generation-helpers.ts')
  assert.match(helpers, /workspaceId: record\.workspaceId \?\? null/)
  const attribution = read('src/services/workspace-attribution.ts')
  assert.match(attribution, /attribution\.workspaceType === 'team' \? null : userId \?\? null/)
})
