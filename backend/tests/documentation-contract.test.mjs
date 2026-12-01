import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const publicDocs = [
  'README.md',
  'README.en.md',
  'CONTRIBUTING.md',
  'SECURITY.md',
  'CODE_OF_CONDUCT.md',
  'CHANGELOG.md',
  'NOTICE.md',
  'docs/configuration.md',
  'docs/deployment.md',
  'docs/repo-wiki.md',
  '.github/PULL_REQUEST_TEMPLATE.md',
]

function read(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8')
}

function localLinks(markdown) {
  return [...markdown.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)]
    .map((match) => match[1].trim())
    .filter((target) => !/^(?:https?:|mailto:|#)/.test(target))
    .map((target) => target.split('#')[0])
    .filter(Boolean)
}

test('公开文档与社区文件存在且不超过 300 行', () => {
  for (const relative of publicDocs) {
    const content = read(relative)
    const lines = content.trimEnd().split('\n').length
    assert.ok(lines <= 300, `${relative} 超过 300 行：${lines}`)
  }
})

test('公开文档的本地 Markdown 链接均存在', () => {
  for (const relative of publicDocs) {
    for (const target of localLinks(read(relative))) {
      const resolved = path.resolve(root, path.dirname(relative), decodeURIComponent(target))
      assert.ok(fs.existsSync(resolved), `${relative} 链接不存在：${target}`)
    }
  }
})

test('README 不再包含过时部署与统计描述', () => {
  const readme = read('README.md')
  for (const stale of [
    '零配置启动', '30 张表', '后端 46 个', '前端 26 个',
    'drama-mill.common.inc', 'aliyun-drama', 'npm | 9+', '免 Docker',
  ]) {
    assert.ok(!readme.includes(stale), `README 仍包含过时描述：${stale}`)
  }
  assert.ok(readme.includes('docker compose logs -f drama-mill'))
  assert.ok(readme.includes('>=22.13.0'))
  assert.ok(readme.includes('npm `>=10`'))
})

test('部署文档与 Compose 服务名和持久化路径一致', () => {
  const deployment = read('docs/deployment.md')
  const compose = read('docker-compose.yml')
  assert.match(compose, /^  drama-mill:/m)
  assert.ok(deployment.includes('docker compose logs -f drama-mill'))
  assert.ok(deployment.includes('./backend/workspace'))
  assert.ok(deployment.includes('mysql-data'))
  assert.ok(deployment.includes('REMOTE_HOST=deploy@example.com'))
})

test('配置文档覆盖条件密钥、数据库优先级和轮换影响', () => {
  const configuration = read('docs/configuration.md')
  for (const required of [
    'DATABASE_URL', 'MYSQL_*', 'JWT_SECRET', 'MEDIA_SIGNING_SECRET',
    'OPEN_API_HASH_SECRET', 'OPEN_CALLBACK_SECRET_KEY',
    'WORKSPACE_MEDIA_SECRET', 'ALLOW_PRIVATE_OUTBOUND', 'HOST_UID',
  ]) {
    assert.ok(configuration.includes(required), `配置文档缺少 ${required}`)
  }
  assert.ok(configuration.includes('必须重新创建并分发 Key'))
  assert.ok(configuration.includes('必须重新录入'))
})

test('公开文档不含内部安全审查报告', () => {
  for (const relative of publicDocs) {
    assert.ok(!relative.includes('安全审查') && !relative.includes('安全修复确认'), `${relative} 不应为公开文档`)
  }
  // 发布集以 git 追踪为准：本地允许留存未追踪的内部报告，但绝不允许入库
  const tracked = execFileSync('git', ['ls-files', '-z', '--', 'docs/'], { cwd: root })
    .toString('utf8').split('\0').filter(Boolean)
    .filter((name) => name.includes('安全审查') || name.includes('安全修复确认'))
  assert.deepEqual(tracked, [], `git 追踪集仍包含内部安全报告：${tracked.join(', ')}`)
})

test('Nginx 默认媒体回源且兼容 Docker 前端产物', () => {
  const common = read('nginx/drama-mill.common.conf')
  assert.ok(!common.includes('alias /opt/drama-mill/data/static/'))
  assert.match(common, /location \/_nuxt\/\s*\{[^}]*proxy_pass http:\/\/127\.0\.0\.1:5679;/s)
  assert.ok(common.includes('location = /disk_status'))
  assert.ok(read('nginx/drama-mill.private-static.conf').includes('proxy_pass http://127.0.0.1:5679;'))
})

test('CI、依赖更新与发布流程覆盖计划门禁', () => {
  const files = [
    '.github/workflows/ci.yml',
    '.github/workflows/release.yml',
    '.github/workflows/publish-image.yml',
    '.github/dependabot.yml',
    'scripts/check-release-secrets.mjs',
    'scripts/check-nginx-config.sh',
    'scripts/compose-smoke.sh',
  ]
  for (const relative of files) {
    assert.ok(read(relative).trimEnd().split('\n').length <= 300, `${relative} 超过 300 行`)
  }
  const ci = read('.github/workflows/ci.yml')
  for (const required of [
    'npm --prefix backend run typecheck',
    'npm --prefix backend test',
    'npm --prefix frontend test',
    'npm --prefix frontend run generate',
    'linux/amd64,linux/arm64',
    'bash scripts/check-nginx-config.sh',
    'bash scripts/compose-smoke.sh',
    'node scripts/check-release-secrets.mjs',
  ]) {
    assert.ok(ci.includes(required), `CI 缺少 ${required}`)
  }
  const release = read('.github/workflows/release.yml')
  assert.ok(release.includes("tags: ['v*']"))
  assert.ok(release.includes('anchore/sbom-action@'))
  assert.ok(release.includes('softprops/action-gh-release@'))
  const publish = read('.github/workflows/publish-image.yml')
  assert.ok(publish.includes("if: inputs.confirm == 'PUBLISH'"))
  assert.ok(publish.includes('environment: ghcr-publish'))
  assert.ok(publish.includes('type=raw,value=latest,enable=${{ steps.release.outputs.stable }}'))
  assert.ok(!publish.includes('push:\n    tags:'))
  assert.ok(release.includes('make_latest: ${{ steps.release.outputs.stable }}'))
})
