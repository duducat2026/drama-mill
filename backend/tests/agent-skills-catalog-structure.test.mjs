import { readFileSync, existsSync, globSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const root = new URL('..', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

/**
 * U1 结构锁定：director 技能种子（B-005 文案改写版）与品牌词零残留。
 * frontmatter 规范：name 匹配 ^[a-z0-9-]+$、description 非空、category 值域固定。
 */

const SEEDS = ['short-drama-hook', 'news-broadcast', 'product-seeding']
const CATEGORIES = new Set(['创作', '工具箱'])

function frontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  const out = {}
  if (m) for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':')
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  return out
}

test('three director skill seeds exist under workspace/skills/director/', () => {
  for (const id of SEEDS) {
    const file = `workspace/skills/director/${id}/SKILL.md`
    assert.ok(existsSync(new URL(file, root)), `missing seed: ${file}`)
    const fm = frontmatter(read(file))
    assert.match(fm.name || '', /^[a-z0-9-]+$/, `${id}: name must be lowercase-hyphen`)
    assert.equal(fm.name, id, `${id}: frontmatter name must equal directory name`)
    assert.ok((fm.description || '').length >= 8, `${id}: description required`)
    assert.ok(CATEGORIES.has(fm.category), `${id}: category must be one of 创作/工具箱`)
  }
})

test('seed descriptions follow the rewritten copy table (B-005/B-006), not raw vendor wording', () => {
  const descs = SEEDS.map(id => frontmatter(read(`workspace/skills/director/${id}/SKILL.md`)).description)
  assert.ok(descs.some(d => d.startsWith('短剧创作：')), 'short-drama-hook 描述应以「短剧创作：」开头')
  assert.ok(descs.some(d => d.startsWith('资讯播报：')), 'news-broadcast 描述应以「资讯播报：」开头')
  assert.ok(descs.some(d => d.startsWith('商品种草：')), 'product-seeding 描述应以「商品种草：」开头')
})

test('skill seeds keep the gate discipline: methodology only, never bypass confirmation', () => {
  for (const id of SEEDS) {
    const body = read(`workspace/skills/director/${id}/SKILL.md`)
    // 每份技能都显式重申成本口径来自 estimate_series_cost
    assert.match(body, /estimate_series_cost/, `${id}: must restate cost tool discipline`)
    assert.doesNotMatch(body, /无需确认|跳过确认|自动执行/)
  }
})

test('zero brand-word residue: 万镜/WonderClip/镜仔 absent from frontend app and backend workspace', () => {
  const BRAND = /万镜|WonderClip|镜仔/i
  const scanDirs = [
    new URL('../frontend/app', import.meta.url),
    new URL('workspace', import.meta.url),
  ]
  for (const dir of scanDirs) {
    const files = globSync('**/*.{vue,ts,js,md,css,json}', { cwd: fileURLToPath(dir) })
    for (const f of files) {
      const raw = readFileSync(new URL(f, dir), 'utf8')
      assert.doesNotMatch(raw, BRAND, `brand word residue in ${dir.pathname}${f}`)
    }
  }
})
