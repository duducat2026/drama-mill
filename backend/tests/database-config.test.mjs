import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveDatabaseConfig } from '../src/config/database.ts'

test('DATABASE_URL 优先并正确解码连接信息', () => {
  const raw = ' mysql://user%40team:p%40ss%3Aword@db.example.com:3307/drama%5Fmill '
  const config = resolveDatabaseConfig({
    DATABASE_URL: raw,
    MYSQL_HOST: 'ignored.example.com',
    MYSQL_USER: 'ignored',
    MYSQL_PASSWORD: 'ignored',
  }, false)
  assert.equal(config.url, raw.trim())
  assert.equal(config.host, 'db.example.com')
  assert.equal(config.port, 3307)
  assert.equal(config.user, 'user@team')
  assert.equal(config.password, 'p@ss:word')
  assert.equal(config.database, 'drama_mill')
})

test('分项配置按裸机与容器选择默认主机并编码 URL', () => {
  const env = { MYSQL_USER: 'user@team', MYSQL_PASSWORD: 'p@ss:/?#' }
  const bareMetal = resolveDatabaseConfig(env, false)
  assert.equal(bareMetal.host, '127.0.0.1')
  assert.equal(bareMetal.port, 3306)
  assert.equal(bareMetal.database, 'drama_mill')
  assert.equal(bareMetal.url, `mysql://user%40team:p%40ss%3A%2F%3F%23@127.0.0.1:3306/drama_mill`)
  assert.equal(resolveDatabaseConfig(env, true).host, 'host.docker.internal')
})

test('拒绝非法数据库 URL', () => {
  const invalid = [
    'mysql://user:pass@host:3306/',
    'mysql://user:pass@host:3306/-option',
    'mysql://user:pass@host:3306/db%5Cname',
    'mysql://user:p%0Aass@host:3306/drama_mill',
    'mysql://user:pass@host:0/drama_mill',
    'postgres://user:pass@host:3306/drama_mill',
    'not-a-url',
  ]
  for (const DATABASE_URL of invalid) {
    assert.throws(() => resolveDatabaseConfig({ DATABASE_URL }, false), Error, DATABASE_URL)
  }
})

test('拒绝缺失凭据、非法端口、主机与数据库名', () => {
  assert.throws(() => resolveDatabaseConfig({}, false), /MYSQL_USER 或 MYSQL_PASSWORD/)
  assert.throws(() => resolveDatabaseConfig({
    MYSQL_USER: 'user', MYSQL_PASSWORD: 'pass', MYSQL_PORT: '65536',
  }, false), /MYSQL_PORT/)
  assert.throws(() => resolveDatabaseConfig({
    MYSQL_USER: 'user', MYSQL_PASSWORD: 'pass', MYSQL_HOST: 'bad host',
  }, false), /MYSQL_HOST/)
  assert.throws(() => resolveDatabaseConfig({
    MYSQL_USER: 'user\nname', MYSQL_PASSWORD: 'pass',
  }, false), /控制字符/)
  for (const MYSQL_DATABASE of ['-option', 'db/name', 'db\\name', 'db?name']) {
    assert.throws(() => resolveDatabaseConfig({
      MYSQL_USER: 'user', MYSQL_PASSWORD: 'pass', MYSQL_DATABASE,
    }, false), /MYSQL_DATABASE|MYSQL_USER/)
  }
})
