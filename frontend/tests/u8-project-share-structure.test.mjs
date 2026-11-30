import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

const card = read('app/components/ProjectCard.vue')
const launcher = read('app/pages/index.vue')
const grants = read('app/composables/useProjectGrants.ts')
const dialog = read('app/components/workspace/ProjectShareDialog.vue')
const api = read('app/api/workspace.ts')

test('U8 project cards gate status, delete and share by real capabilities', () => {
  assert.match(card, /props\.drama\.access\?\.can_edit !== false/)
  assert.match(card, /props\.drama\.access\?\.can_manage !== false/)
  assert.match(card, /:disabled="!canEditProject"/)
  assert.match(card, /v-if="canManageProject" type="button" class="menu-item is-danger"/)
  assert.match(card, /v-if="canShareProject" type="button" class="menu-item"/)
  assert.match(launcher, /@share="d => shareDrama = d"/)
  assert.match(launcher, /<WorkspaceProjectShareDialog :open="!!shareDrama" :drama="shareDrama" @close="shareDrama = null" \/>/)
})

test('U8 project grants keep view/edit/manage independent and revoke all access explicitly', () => {
  assert.match(grants, /if \(!draft\.enabled\)/)
  assert.match(grants, /if \(existing\) await projectGrantAPI\.revoke\(id, userId\)/)
  assert.match(grants, /can_view: true,/)
  assert.match(grants, /can_edit: draft\.can_edit,/)
  assert.match(grants, /can_manage: draft\.can_manage,/)
  assert.match(dialog, /可管理只隐含可查看，不会自动获得编辑权/)
  assert.match(dialog, /:disabled="!drafts\[member\.user_id\]\.enabled \|\| busyUserId === member\.user_id"/)
})

test('U8 project grant API is scoped to a drama and active workspace member', () => {
  assert.match(api, /list: \(dramaId: number\) => api\.get<\{ items: ProjectGrant\[\] \}>\(`\/dramas\/\$\{dramaId\}\/grants`\)/)
  assert.match(api, /set: \(dramaId: number, userId: number, capabilities:/)
  assert.match(api, /revoke: \(dramaId: number, userId: number\) => api\.del\(`\/dramas\/\$\{dramaId\}\/grants\/\$\{userId\}`\)/)
  assert.match(dialog, /仅当前工作室有效成员可授权/)
})
