import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

const api = read('app/api/workspace.ts')
const state = read('app/composables/useWorkspace.ts')
const auth = read('app/composables/useAuth.ts')
const switcher = read('app/components/workspace/WorkspaceSwitcher.vue')
const layout = read('app/layouts/default.vue')
const core = read('app/api/core.ts')

test('U8 workspace API covers list/create/switch and DELETE bodies for owner actions', () => {
  assert.match(api, /list: \(\) => api\.get<\{ items: Workspace\[\]/)
  assert.match(api, /create: \(name: string\) => api\.post<WorkspaceSession/)
  assert.match(api, /switch: \(workspaceId: number\) => api\.post<WorkspaceSession/)
  assert.match(api, /disband: \(password: string, workspaceName: string\) => api\.del</)
  assert.match(core, /del: <T = any>\(p: string, b\?: any\) => req<T>\('DELETE', p, b\)/)
})

test('U8 workspace session replaces the JWT and reloads all workspace-scoped queries', () => {
  assert.match(auth, /function replaceToken\(next: string\)/)
  assert.match(auth, /localStorage\.setItem\(TOKEN_KEY, next\)/)
  assert.match(state, /replaceToken\(data\.token\)/)
  assert.match(state, /window\.location\.reload\(\)/)
  assert.match(state, /loadedUserId\.value === user\.value\?\.id/)
  assert.match(switcher, /await createWorkspace\(newName\.value\)/)
  assert.match(switcher, /await switchWorkspace\(workspace\.id\)/)
})

test('U8 switcher stays before main navigation while the account area remains rightmost', () => {
  assert.ok(layout.indexOf('<WorkspaceSwitcher />') < layout.indexOf('<CommonAppHeaderNav />'))
  assert.match(layout, /<div class="header-right">\s*<CommonLocaleSwitcher \/>\s*<UserMenu \/>\s*<\/div>/)
  assert.match(layout, /\.header-right \{\s*margin-left: auto;/)
  assert.match(switcher, /v-if="enabled" class="ws-create-area"/)
})

test('U8 窄屏顶栏双行化与切换器图标化，收敛规则写在组件内防 scoped 覆盖', () => {
  const css = read('app/assets/styles/workspace.css')
  const nav = read('app/components/common/AppHeaderNav.vue')
  assert.match(layout, /@media \(max-width: 600px\) \{[\s\S]*?\.header-nav \{ order: 5; flex: 1 0 100%; justify-content: space-between; \}/)
  assert.match(layout, /\.brand-text \{ display: none; \}/)
  assert.match(nav, /@media \(max-width: 900px\) \{[\s\S]*?\.nav-link span \{ display: none; \}/)
  assert.match(css, /\.ws-switcher \{ flex: 0 0 auto; \}/)
  assert.match(css, /\.ws-switcher-copy \{ display: none; \}/)
})

test('U8 invite tokens and workspace passwords never enter browser request logs', () => {
  assert.match(core, /requestLogPath\(path: string\)/)
  assert.match(core, /requestLogPath[\s\S]*?\[redacted\]\$2/)
  assert.match(core, /preview\|accept/)
  assert.match(core, /path === '\/auth\/login'/)
  assert.match(core, /path === '\/workspaces\/current'/)
  assert.match(core, /path === '\/workspaces\/transfer-owner'/)
  assert.match(core, /requestLogBody\(path, body\) \|\| ''/)
})
