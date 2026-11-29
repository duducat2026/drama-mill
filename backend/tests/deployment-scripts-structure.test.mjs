import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const deployment = path.join(repoRoot, 'deployment')
const read = name => fs.readFileSync(path.join(deployment, name), 'utf8')

test('部署 shell 脚本通过语法检查、具备可执行权限且不超过 300 行', () => {
  const names = [
    'deploy.sh', 'deploy-remote.sh', 'backup.sh', 'restore.sh',
    'reset-admin-password.sh', 'install-root-scripts.sh', 'drama-mill-services.sh',
  ]
  for (const name of names) {
    const file = path.join(deployment, name)
    const result = spawnSync('bash', ['-n', file], { encoding: 'utf8' })
    assert.equal(result.status, 0, `${name}: ${result.stderr}`)
    assert.notEqual(fs.statSync(file).mode & 0o111, 0, `${name} 缺少可执行权限`)
    assert.ok(read(name).split('\n').length <= 301, `${name} 超过 300 行`)
  }
})

test('裸机部署严格校验版本、锁文件与 readiness', () => {
  const source = read('deploy.sh')
  assert.match(source, /a>22\|\|\(a===22&&b>=13\)/)
  assert.match(source, /createHash\("sha256"\)/)
  assert.match(source, /if ! npm ci; then/)
  assert.doesNotMatch(source, /\|\|\s*npm install\b/)
  assert.doesNotMatch(source, /\bsudo\b/)
  assert.match(source, /--build-only 不能与/)
  assert.match(source, /PORT 必须在 1–65535/)
  assert.match(source, /\/api\/v1\/health\/ready/)
  assert.match(source, /DEPLOY_WAIT_SECONDS:-180/)
  assert.match(source, /timedatectl set-timezone Asia\/Shanghai/)
})

test('远端发布要求显式安全目标且不同步凭据和运行数据', () => {
  const source = read('deploy-remote.sh')
  assert.match(source, /REMOTE_HOST="\$\{REMOTE_HOST:-\}"/)
  assert.match(source, /REMOTE_HOST 必须是 user@host/)
  assert.doesNotMatch(source, /aliyun-drama/)
  assert.match(source, /printf -v remote_command/)
  assert.match(source, /%q/)
  assert.match(source, /--exclude '\.env'/)
  assert.match(source, /--exclude 'backups\/'/)
  assert.match(source, /--exclude 'data\/static\/'/)
  assert.match(source, /--exclude '\.qoder\/'/)
  assert.match(source, /--include 'backend\/workspace\/skills\/\*\*\*'/)
  assert.match(source, /PUBLIC_URL 必须是 HTTP\(S\) 地址/)
  assert.ok(source.indexOf('PUBLIC_URL 必须是') < source.indexOf('ssh -o BatchMode=yes -o ConnectTimeout=10'))
})

test('服务管控与 root 脚本安装使用 readiness 和显式主机', () => {
  const services = read('drama-mill-services.sh')
  assert.match(services, /\/api\/v1\/health\/ready/)
  assert.match(services, /HEALTH_WAIT_SECONDS:-180/)
  assert.match(services, /systemctl start mysqld \|\| \{ err/)
  const installer = read('install-root-scripts.sh')
  assert.doesNotMatch(installer, /aliyun-drama/)
  assert.match(installer, /必须显式设置 REMOTE_HOST/)
})

test('部署负向参数在安装依赖或建立 SSH 连接前失败', () => {
  const run = (name, args, env = {}) => spawnSync('bash', [path.join(deployment, name), ...args], {
    encoding: 'utf8',
    env: { ...process.env, DEPLOY_WAIT_SECONDS: '180', ...env },
    timeout: 5000,
  })
  const conflict = run('deploy.sh', ['--build-only', '--backend-only'])
  assert.notEqual(conflict.status, 0)
  assert.match(conflict.stderr, /不能与/)
  const badHost = run('deploy-remote.sh', [], { REMOTE_HOST: 'user@host;id' })
  assert.notEqual(badHost.status, 0)
  assert.match(badHost.stderr, /REMOTE_HOST 必须是/)
  const badUrl = run('deploy-remote.sh', [], { REMOTE_HOST: 'user@host', PUBLIC_URL: 'ftp://example.com' })
  assert.notEqual(badUrl.status, 0)
  assert.match(badUrl.stderr, /PUBLIC_URL 必须是/)
  const missingHost = run('install-root-scripts.sh', [], { REMOTE_HOST: '' })
  assert.notEqual(missingHost.status, 0)
  assert.match(missingHost.stderr, /必须显式设置 REMOTE_HOST/)
  const badWait = run('drama-mill-services.sh', ['status'], { HEALTH_WAIT_SECONDS: '0' })
  assert.notEqual(badWait.status, 0)
  assert.match(badWait.stderr, /HEALTH_WAIT_SECONDS 必须是正整数/)
})

test('PM2 端口与 backend/.env 及部署脚本使用同一来源', () => {
  const source = fs.readFileSync(path.join(repoRoot, 'ecosystem.config.cjs'), 'utf8')
  assert.match(source, /dotenv['"]\)\.parse/)
  assert.match(source, /PORT: process\.env\.PORT \|\| backendEnv\.PORT \|\| 5679/)
})

test('Shell 变量紧邻中文标点时使用花括号，兼容 macOS Bash 3.2', () => {
  for (const dir of ['scripts', 'deployment']) {
    const root = path.join(repoRoot, dir)
    for (const name of fs.readdirSync(root).filter(name => name.endsWith('.sh'))) {
      const source = fs.readFileSync(path.join(root, name), 'utf8')
      assert.doesNotMatch(source, /\$[A-Za-z_][A-Za-z0-9_]*[^\x00-\x7F]/, `${dir}/${name} 的变量后紧邻中文标点`)
    }
  }
})

test('Docker 环境脚本生成安全配置并拒绝覆盖', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'drama-mill-env-'))
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }))
  const scripts = path.join(temp, 'scripts')
  fs.mkdirSync(scripts)
  for (const name of ['init-docker-env.sh', '.env.docker.example']) {
    const source = name.endsWith('.sh') ? path.join(repoRoot, 'scripts', name) : path.join(repoRoot, name)
    fs.copyFileSync(source, path.join(name.endsWith('.sh') ? scripts : temp, name))
  }
  const script = path.join(scripts, 'init-docker-env.sh')
  const first = spawnSync('bash', [script], { encoding: 'utf8', timeout: 10000 })
  assert.equal(first.status, 0, first.stderr)
  const envPath = path.join(temp, '.env')
  assert.equal(fs.statSync(envPath).mode & 0o777, 0o600)
  const original = fs.readFileSync(envPath, 'utf8')
  const values = Object.fromEntries(original.trim().split('\n').map(line => {
    const separator = line.indexOf('=')
    return [line.slice(0, separator), line.slice(separator + 1)]
  }))
  const secrets = ['MYSQL_ROOT_PASSWORD', 'MYSQL_PASSWORD', 'JWT_SECRET', 'MEDIA_SIGNING_SECRET'].map(key => values[key])
  for (const secret of secrets) assert.match(secret, /^[0-9a-f]{64}$/)
  assert.equal(new Set(secrets).size, secrets.length)
  assert.ok(values.DATABASE_URL.includes(values.MYSQL_PASSWORD))
  assert.equal(values.HOST_UID, String(process.getuid()))
  assert.equal(values.HOST_GID, String(process.getgid()))
  assert.ok(fs.statSync(path.join(temp, 'data')).isDirectory())
  assert.ok(fs.statSync(path.join(temp, 'backend/workspace/skills')).isDirectory())
  const second = spawnSync('bash', [script], { encoding: 'utf8', timeout: 10000 })
  assert.notEqual(second.status, 0)
  assert.match(second.stderr, /拒绝覆盖/)
  assert.equal(fs.readFileSync(envPath, 'utf8'), original)
})

test('npm 入口包含数据库检查、备份、恢复与口令重置', () => {
  const rootPackage = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'))
  const backendPackage = JSON.parse(fs.readFileSync(path.join(repoRoot, 'backend', 'package.json'), 'utf8'))
  for (const name of ['db:check', 'backup', 'restore', 'reset-admin-password']) {
    assert.ok(rootPackage.scripts[name], `根 package.json 缺少 ${name}`)
    assert.ok(backendPackage.scripts[name], `backend package.json 缺少 ${name}`)
  }
  assert.ok(backendPackage.scripts['typecheck:scripts'])
})
