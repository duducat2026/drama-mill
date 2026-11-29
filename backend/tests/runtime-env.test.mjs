import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { prepareStorageDirectories, validateRuntimeEnv } from '../src/config/runtime-env.ts'

const secret = 's'.repeat(64)
const baseEnv = () => ({
  DATABASE_URL: `mysql://dramamill:${secret}@mysql:3306/drama_mill`,
  JWT_SECRET: secret,
  PORT: '5679',
  CORS_ORIGINS: 'http://localhost:3013,http://127.0.0.1:5679',
})

test('合法环境通过启动预检', () => {
  assert.deepEqual(validateRuntimeEnv(baseEnv()), [])
})

test('拒绝空密钥、占位密钥和弱密钥', () => {
  assert.throws(() => validateRuntimeEnv({ ...baseEnv(), JWT_SECRET: '' }), /JWT_SECRET 未配置/)
  assert.throws(() => validateRuntimeEnv({ ...baseEnv(), JWT_SECRET: 'CHANGE_ME' }), /公开占位值/)
  assert.throws(() => validateRuntimeEnv({ ...baseEnv(), JWT_SECRET: 'short' }), /长度不足/)
})

test('拒绝 root 容器用户与非法端口', () => {
  assert.throws(() => validateRuntimeEnv({ ...baseEnv(), HOST_UID: '0' }), /禁止以 root/)
  assert.throws(() => validateRuntimeEnv({ ...baseEnv(), PORT: '70000' }), /PORT/)
})

test('U8 必须配置媒体密钥并接受废弃别名', () => {
  assert.throws(() => validateRuntimeEnv({ ...baseEnv(), WORKSPACES_ENABLED: 'true' }), /MEDIA_SIGNING_SECRET/)
  const warnings = validateRuntimeEnv({
    ...baseEnv(), WORKSPACES_ENABLED: 'true', WORKSPACE_MEDIA_SECRET: secret,
  })
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /已废弃/)
})

test('U7 校验两项密钥和回调主机格式', () => {
  const enabled = { ...baseEnv(), OPEN_API_ENABLED: 'true' }
  assert.throws(() => validateRuntimeEnv(enabled), /OPEN_API_HASH_SECRET/)
  assert.doesNotThrow(() => validateRuntimeEnv({
    ...enabled,
    OPEN_API_HASH_SECRET: secret,
    OPEN_CALLBACK_SECRET_KEY: secret,
    OPEN_CALLBACK_ALLOWED_HOSTS: 'hooks.example.com',
  }))
  assert.throws(() => validateRuntimeEnv({
    ...enabled,
    OPEN_API_HASH_SECRET: secret,
    OPEN_CALLBACK_SECRET_KEY: secret,
    OPEN_CALLBACK_ALLOWED_HOSTS: 'https://hooks.example.com/path',
  }), /主机名/)
})

test('数据库连接串拒绝错误协议和占位密码', () => {
  assert.throws(() => validateRuntimeEnv({
    ...baseEnv(), DATABASE_URL: `mysql://user:${secret}@mysql:3306/`,
  }), /数据库名/)
  assert.throws(() => validateRuntimeEnv({
    ...baseEnv(), DATABASE_URL: 'mysql://user:CHANGE_ME@mysql:3306/drama_mill',
  }), /公开占位值/)
})

test('存储目录创建后可写且不残留探针文件', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drama-mill-env-'))
  try {
    const env = {
      ...baseEnv(),
      STORAGE_PATH: path.join(root, 'static'),
      WORKSPACE_PATH: path.join(root, 'workspace'),
    }
    const directories = prepareStorageDirectories(env)
    assert.equal(directories.length, 9)
    for (const dir of directories) {
      assert.equal(fs.statSync(dir).isDirectory(), true)
      assert.equal(fs.readdirSync(dir).some(name => name.startsWith('.drama-mill-write-test-')), false)
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
