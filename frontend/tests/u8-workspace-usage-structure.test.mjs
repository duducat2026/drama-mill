import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

const settings = read('app/pages/settings.vue')
const panel = read('app/components/settings/SettingsWorkspacePanel.vue')
const usage = read('app/components/workspace/WorkspaceUsagePanel.vue')
const state = read('app/composables/useWorkspaceUsage.ts')
const api = read('app/api/workspace.ts')

test('U8 workspace settings are a URL-driven lazy panel with overview and permissions', () => {
  assert.match(settings, /\{ id: 'workspace', label: '工作室', icon: Building2 \}/)
  assert.match(settings, /<LazySettingsWorkspacePanel v-else-if="tab === 'workspace'" \/>/)
  assert.match(settings, /definePageMeta\(\{ key: route => route\.path \}\)/)
  assert.match(panel, /<WorkspaceUsagePanel @loaded="overviewUsage = \$event" \/>/)
  assert.match(panel, /<MemberManager v-if="isTeam" @loaded="memberCount = \$event" \/>/)
  assert.match(panel, /“可管理”不隐含“可编辑”/)
})

test('U8 usage displays storage and monthly cost including reservations and blocked state', () => {
  assert.match(api, /used_bytes: number/)
  assert.match(api, /reserved_bytes: number/)
  assert.match(api, /used_cny: number/)
  assert.match(api, /reserved_cny: number/)
  assert.match(usage, /usage\.storage\.blocked/)
  assert.match(usage, /usage\.monthly_cost\.blocked/)
  assert.match(usage, /预留 \{\{ formatBytes\(usage\.storage\.reserved_bytes\) \}\}/)
  assert.match(usage, /预留 ¥ \{\{ usage\.monthly_cost\.reserved_cny\.toFixed\(2\) \}\}/)
})

test('U8 quota editing is limited to team owner/admin and validates non-negative limits', () => {
  assert.match(usage, /currentWorkspace\.value\?\.type === 'team'/)
  assert.match(usage, /currentWorkspace\.value\.role === 'owner' \|\| currentWorkspace\.value\.role === 'admin'/)
  assert.match(state, /Number\(quotaGb\) < 0/)
  assert.match(state, /Number\(budget\) < 0/)
  assert.match(state, /storage_quota_bytes: quotaGb \? Math\.round\(Number\(quotaGb\) \* GIB\) : null/)
  assert.match(state, /monthly_cost_budget_cny: budget \? Number\(budget\) : null/)
})

test('U8 usage avoids calling the disabled endpoint in compatibility mode', () => {
  assert.match(usage, /loaded && !enabled/)
  assert.match(usage, /watch\(enabled, value => \{ if \(value\) load\(\) \}, \{ immediate: true \}\)/)
  assert.match(panel, /api\.get\('\/dramas\/stats'\)/)
})
