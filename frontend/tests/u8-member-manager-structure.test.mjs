import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

const members = read('app/composables/useWorkspaceMembers.ts')
const manager = read('app/components/workspace/MemberManager.vue')
const invite = read('app/pages/invite/[token].vue')
const login = read('app/pages/login.vue')
const app = read('app/app.vue')

test('U8 member management keeps invite operations owner/admin only', () => {
  assert.match(members, /currentWorkspace\.value\?\.type === 'team'/)
  assert.match(members, /currentWorkspace\.value\.role === 'owner' \|\| currentWorkspace\.value\.role === 'admin'/)
  assert.match(members, /canManage\.value \? workspaceInviteAPI\.list\(\) : Promise\.resolve\(\{ items: \[\] \}\)/)
  assert.match(manager, /v-if="canManage && member\.role !== 'owner' && member\.user_id !== userId"/)
  assert.match(manager, /watch\(\(\) => currentWorkspace\.value\?\.id, load, \{ immediate: true \}\)/)
})

test('U8 invitations expose the token once and support revoke/history states', () => {
  assert.match(manager, /createdInvite\.value = await createInvite/)
  assert.match(manager, /密钥仅展示一次/)
  assert.match(manager, /await revokeInvite\(item\.id\)/)
  assert.match(manager, /if \(item\.accepted_at\) return '已接受'/)
  assert.match(manager, /if \(item\.revoked_at\) return '已撤销'/)
})

test('U8 invite acceptance preserves the destination through login and applies the new session', () => {
  assert.match(invite, /workspaceInviteAPI\.preview\(token\.value\)/)
  assert.match(invite, /workspaceInviteAPI\.accept\(token\.value\)/)
  assert.match(invite, /applySession\(result\)/)
  assert.match(invite, /navigateTo\('\/settings\?tab=workspace'\)/)
  assert.match(invite, /login\?redirect=\$\{encodeURIComponent/)
  assert.match(login, /target\.startsWith\('\/'\) && !target\.startsWith\('\/\/'\) && !target\.startsWith\('\/login'\)/)
  assert.match(login, /navigateTo\(landingPath\(me\)\)/)
  assert.match(app, /@import '~\/assets\/styles\/workspace-invite\.css'/)
})
