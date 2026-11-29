import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

// U6 成本预估闸门：价源唯一（lookupPrice 链）、与记账同式、独立薄路由、任务快照兜底
const root = new URL('../src/', import.meta.url)
const read = (p) => readFileSync(new URL(p, root), 'utf8')

const estimateSvc = read('services/cost-estimate.ts')
const estimateRoute = read('routes/estimate.ts')
const genGen = read('services/generation-generate.ts')
const indexTs = read('index.ts')
const panel = readFileSync(new URL('../../frontend/app/components/BatchProductionPanel.vue', import.meta.url), 'utf8')

test('estimate service uses the single lookup price chain', () => {
  assert.match(estimateSvc, /import \{ lookupPrice \} from '\.\/cost-price-lookup\.js'/)
  // 禁止绕开查价链直查价表
  assert.ok(!estimateSvc.includes('modelPrices') && !estimateSvc.includes('deriveCatalogPlans'), '预估不得自建价源')
  // 与 recordVideoUsage 同式：video_second × unitPrice
  assert.match(estimateSvc, /billingType === 'video_second'/)
  assert.match(estimateSvc, /unitUser \* seconds \* count/)
})

test('estimate route is mounted as its own thin router', () => {
  assert.match(indexTs, /import estimate from '\.\/routes\/estimate\.js'/)
  assert.match(indexTs, /api\.route\('\/estimate', estimate\)/)
  assert.match(estimateRoute, /app\.post\('\/video'/)
  // 模型解析沿用「指定配置 → 当前启用」链，用户与工作室同时限定
  assert.match(estimateRoute, /getConfigById\(Number\(body\.configId\), user\.id, attribution\.workspaceId\)/)
  assert.match(estimateRoute, /getActiveConfig\('video', user\.id, attribution\.workspaceId\)/)
})

test('generateVideo snapshots the estimate onto the task when caller omitted it', () => {
  assert.match(genGen, /params\.estimateUserPrice === undefined/)
  assert.ok(genGen.includes('estimateUserPrice: params.estimateUserPrice ?? undefined'), '快照需进 sys_task extras')
})

test('batch panel shows estimate via child component, no inline price math', () => {
  // 贴线文件只挂接：不允许出现本地乘法算价
  assert.ok(!/unitPrice\s*\*/.test(panel), '面板禁止就地价算')
})
