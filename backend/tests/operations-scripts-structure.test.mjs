import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const readScript = name => fs.readFileSync(path.join(backendRoot, 'scripts', name), 'utf8')

function runScript(name, args = [], env = {}) {
  return spawnSync(process.execPath, ['--import', 'tsx', path.join(backendRoot, 'scripts', name), ...args], {
    cwd: backendRoot,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 15000,
  })
}

test('运维脚本不导入会触发迁移的数据库入口', () => {
  for (const name of ['backup.ts', 'restore.ts', 'check-database.ts', 'reset-admin-password.ts']) {
    assert.doesNotMatch(readScript(name), /src\/db\/index/, `${name} 不能触发运行时迁移`)
    assert.match(readScript(name), /dotenv\/config/)
  }
})

test('MySQL CLI 使用临时 defaults 文件且密码不进入命令行', () => {
  const source = readScript('mysql-cli.ts')
  assert.match(source, /--defaults-extra-file=/)
  assert.match(source, /mode: 0o600/)
  assert.match(source, /fs\.rmSync\(temp/)
  assert.match(source, /--single-transaction/)
  assert.match(source, /--set-gtid-purged=OFF/)
  assert.doesNotMatch(source, /--password=/)
  assert.doesNotMatch(source, /`-p/)
})

test('管理员口令重置使用事务、行锁与令牌版本递增', () => {
  const source = readScript('reset-admin-password.ts')
  assert.match(source, /beginTransaction/)
  assert.match(source, /FOR UPDATE/)
  assert.match(source, /token_version = token_version \+ 1/)
  assert.match(source, /bcrypt\.hashSync\(password, 10\)/)
  assert.match(source, /randomBytes\(24\)\.toString\('base64url'\)/)
  assert.match(source, /口令文件必须是普通文件/)
  assert.match(source, /bytes < 12/)
  assert.match(source, /bytes > 72/)
})

test('备份、恢复与口令重置提供无数据库副作用的帮助入口', () => {
  for (const name of ['backup.ts', 'restore.ts', 'reset-admin-password.ts']) {
    const result = runScript(name, ['--help'])
    assert.equal(result.status, 0, `${name}: ${result.stderr}`)
    assert.match(result.stdout, /用法:/)
  }
})

test('口令文件在连接数据库前完成长度校验', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drama-mill-password-'))
  try {
    const file = path.join(root, 'password.txt')
    fs.writeFileSync(file, 'short\n', { mode: 0o600 })
    const result = runScript('reset-admin-password.ts', ['--password-file', file], {
      DATABASE_URL: 'mysql://user:pass@127.0.0.1:3306/drama_mill',
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /至少需要 12 个字节/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
