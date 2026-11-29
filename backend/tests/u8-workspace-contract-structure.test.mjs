import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

const routes = read('src/routes/workspaces.ts')
const invites = read('src/routes/workspace-invites.ts')

test('U8 team creation immediately issues claims for the new workspace', () => {
  assert.match(routes, /const workspace = await createTeamWorkspace/)
  assert.match(routes, /const claims = await claimsForWorkspace\(c\.get\('user'\)\.id, workspace\.id\)/)
  assert.match(routes, /const workspaces = await listUserWorkspaces\(c\.get\('user'\)\.id\)/)
  assert.match(routes, /return created\(c, \{ workspace, workspaces, token: signToken/)
})

test('U8 workspace switching rechecks live membership before signing a token', () => {
  assert.match(routes, /if \(!user\.workspaceIds\?\.includes\(workspaceId\)\) return notFound/)
  assert.match(routes, /const claims = await claimsForWorkspace\(user\.id, workspaceId\)/)
  assert.match(routes, /if \(!claims\) return notFound/)
  assert.match(routes, /return success\(c, \{ token, workspace \}\)/)
})

test('U8 transfer, disband and invite acceptance return replacement tokens', () => {
  assert.match(routes, /transferred: true, token: signToken/)
  assert.match(routes, /disbanded: true, token: signToken/)
  assert.match(invites, /const claims = await claimsForWorkspace\(user\.id, result\.workspace\.id\)/)
  assert.match(invites, /return success\(c, \{ \.\.\.result, token: signToken/)
})
