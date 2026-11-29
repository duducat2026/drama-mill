import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const password = 'test-password'

function installFakeTools(root) {
  const common = [
    "const fs = require('node:fs')",
    'const args = process.argv.slice(2)',
    "const defaultsArg = args.find(arg => arg.startsWith('--defaults-extra-file='))",
    "const defaults = defaultsArg ? defaultsArg.slice('--defaults-extra-file='.length) : null",
    "fs.appendFileSync(process.env.TOOL_CAPTURE, JSON.stringify({ tool: TOOL_NAME, args, defaults, defaultsMode: defaults ? fs.statSync(defaults).mode & 0o777 : null }) + '\\n')",
  ].join('\n')
  const dumpBody = "process.stdout.write('-- BACKUP\\n')"
  const mysqlBody = [
    "let input = ''",
    "process.stdin.setEncoding('utf8')",
    "process.stdin.on('data', chunk => { input += chunk })",
    "process.stdin.on('end', () => {",
    "  fs.appendFileSync(process.env.MYSQL_INPUT_CAPTURE, JSON.stringify(input) + '\\n')",
    '  const state = process.env.MYSQL_STATE',
    '  const count = fs.existsSync(state) ? Number(fs.readFileSync(state, 8)) + 1 : 1',
    '  fs.writeFileSync(state, String(count))',
    "  if (process.env.FAKE_FAIL_FIRST_MYSQL === '1' && count === 1) process.exitCode = 1",
    '})',
  ].join('\n')
  const tools = {}
  for (const [name, body] of [['mysqldump', dumpBody], ['mysql', mysqlBody]]) {
    const file = path.join(root, name)
    fs.writeFileSync(file, `#!/usr/bin/env node\nconst TOOL_NAME = '${name}'\n${common}\n${body}\n`, { mode: 0o700 })
    tools[name] = file
  }
  return tools
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drama-mill-ops-'))
  const tmp = path.join(root, 'tmp')
  fs.mkdirSync(tmp)
  const paths = {
    storage: path.join(root, '源 数据'),
    workspace: path.join(root, '工作 区'),
    video: path.join(root, '外置 视频'),
  }
  writeData(paths, 'original')
  const tools = installFakeTools(root)
  const env = environment(root, paths, tools)
  return { root, paths, tools, env }
}

function environment(root, paths, tools, extra = {}) {
  return {
    ...process.env,
    DATABASE_URL: `mysql://user:${password}@127.0.0.1:3306/drama_mill`,
    STORAGE_PATH: paths.storage,
    ASSET_PATH: path.join(paths.storage, 'images'),
    VIDEO_PATH: paths.video,
    MERGED_PATH: path.join(paths.storage, 'merged'),
    UPLOAD_PATH: path.join(paths.storage, 'uploads'),
    AUDIO_PATH: path.join(paths.storage, 'audio'),
    TEMP_PATH: path.join(paths.storage, 'temp'),
    WORKSPACE_PATH: paths.workspace,
    MYSQL_DUMP_BIN: tools.mysqldump,
    MYSQL_CLIENT_BIN: tools.mysql,
    TOOL_CAPTURE: path.join(root, 'tools.jsonl'),
    MYSQL_INPUT_CAPTURE: path.join(root, 'mysql-input.jsonl'),
    MYSQL_STATE: path.join(root, 'mysql-state'),
    TMPDIR: path.join(root, 'tmp'),
    FAKE_FAIL_FIRST_MYSQL: '0',
    ...extra,
  }
}

function writeData(paths, value) {
  fs.mkdirSync(paths.storage, { recursive: true })
  fs.mkdirSync(paths.video, { recursive: true })
  fs.mkdirSync(path.join(paths.workspace, 'skills'), { recursive: true })
  fs.writeFileSync(path.join(paths.storage, 'marker.txt'), value)
  fs.writeFileSync(path.join(paths.workspace, 'skills', 'SKILL.md'), value)
  fs.writeFileSync(path.join(paths.video, 'marker.txt'), value)
}

function runScript(name, args, env) {
  return spawnSync(process.execPath, ['--import', 'tsx', path.join(backendRoot, 'scripts', name), ...args], {
    cwd: backendRoot,
    encoding: 'utf8',
    env,
    timeout: 30000,
  })
}

function assertSuccess(result) {
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${result.error || ''}`)
}

function readJsonLines(file) {
  if (!fs.existsSync(file)) return []
  return fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line))
}

function findTempDirs(root, prefix) {
  const found = []
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      if (entry.name.startsWith(prefix)) found.push(path.join(dir, entry.name))
      walk(path.join(dir, entry.name))
    }
  }
  walk(root)
  return found
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

test('备份与文件恢复支持 Unicode 路径、外置目录和权限保护', () => {
  const { root, paths, env } = fixture()
  try {
    const output = path.join(root, '备份 输出')
    assertSuccess(runScript('backup.ts', ['--output', output], env))
    const manifest = JSON.parse(fs.readFileSync(path.join(output, 'manifest.json'), 'utf8'))
    assert.deepEqual(manifest.files.map(file => file.source), ['STORAGE_PATH', 'VIDEO_PATH', 'WORKSPACE_PATH'])
    assert.equal(manifest.files[0].basename, '源 数据')
    assert.equal(fs.statSync(output).mode & 0o777, 0o700)
    assert.equal(fs.statSync(path.join(output, 'database.sql')).mode & 0o777, 0o600)
    assert.equal(fs.statSync(path.join(output, 'manifest.json')).mode & 0o777, 0o600)
    assert.equal(manifest.database.sha256, sha256(fs.readFileSync(path.join(output, 'database.sql'))))

    const calls = readJsonLines(env.TOOL_CAPTURE)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].tool, 'mysqldump')
    assert.equal(calls[0].defaultsMode, 0o600)
    assert.ok(calls[0].args.every(arg => !arg.includes(password)))
    assert.equal(fs.existsSync(calls[0].defaults), false)

    const restoredPaths = {
      storage: path.join(root, '恢复 存储'),
      workspace: path.join(root, '恢复 工作区'),
      video: path.join(root, '恢复 外置'),
    }
    writeData(restoredPaths, 'new')
    const restoreEnv = environment(root, restoredPaths, { mysqldump: env.MYSQL_DUMP_BIN, mysql: env.MYSQL_CLIENT_BIN })
    assertSuccess(runScript('restore.ts', ['--from', output, '--yes', '--files-only'], restoreEnv))
    for (const dir of Object.values(restoredPaths)) {
      const file = dir === restoredPaths.workspace ? path.join(dir, 'skills', 'SKILL.md') : path.join(dir, 'marker.txt')
      assert.equal(fs.readFileSync(file, 'utf8'), 'original')
      const previous = fs.readdirSync(root).find(name => name.startsWith(`${path.basename(dir)}.before-restore-`))
      assert.ok(previous, `${dir} 的原目录应被保留`)
      const previousFile = dir === restoredPaths.workspace
        ? path.join(root, previous, 'skills', 'SKILL.md')
        : path.join(root, previous, 'marker.txt')
      assert.equal(fs.readFileSync(previousFile, 'utf8'), 'new')
    }
    assert.deepEqual(findTempDirs(root, '.drama-mill-restore-'), [])
    assert.equal(readJsonLines(env.MYSQL_INPUT_CAPTURE).length, 0)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('恢复准备失败时清理全部临时目录且不覆盖现有文件', () => {
  const { root, paths, env } = fixture()
  try {
    const output = path.join(root, 'backup')
    assertSuccess(runScript('backup.ts', ['--output', output], env))
    const manifestFile = path.join(output, 'manifest.json')
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
    const damaged = manifest.files.find(file => file.source === 'VIDEO_PATH')
    const content = '损坏的归档'
    fs.writeFileSync(path.join(output, damaged.file), content)
    damaged.sha256 = sha256(content)
    fs.writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`)
    const result = runScript('restore.ts', ['--from', output, '--yes', '--files-only'], env)
    assert.notEqual(result.status, 0)
    assert.deepEqual(findTempDirs(root, '.drama-mill-restore-'), [])
    assert.equal(fs.readFileSync(path.join(paths.storage, 'marker.txt'), 'utf8'), 'original')
    assert.equal(fs.readFileSync(path.join(paths.video, 'marker.txt'), 'utf8'), 'original')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('数据库恢复失败时使用恢复前快照自动回滚', () => {
  const { root, paths, env } = fixture()
  try {
    const output = path.join(root, 'backup')
    assertSuccess(runScript('backup.ts', ['--output', output], env))
    const result = runScript('restore.ts', ['--from', output, '--yes'], {
      ...env,
      FAKE_FAIL_FIRST_MYSQL: '1',
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /mysql 执行失败/)
    const inputs = readJsonLines(env.MYSQL_INPUT_CAPTURE)
    assert.equal(inputs.length, 2)
    assert.equal(inputs[1], inputs[0])
    assert.equal(fs.readFileSync(path.join(paths.storage, 'marker.txt'), 'utf8'), 'original')
    assert.deepEqual(findTempDirs(root, '.drama-mill-restore-'), [])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('备份拒绝符号链接并清理未完成的临时目录', () => {
  const { root, paths, env } = fixture()
  try {
    fs.symlinkSync('marker.txt', path.join(paths.storage, 'link.txt'))
    const output = path.join(root, 'backup')
    const result = runScript('backup.ts', ['--output', output], env)
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /符号链接/)
    assert.equal(fs.existsSync(output), false)
    assert.deepEqual(findTempDirs(root, '.drama-mill-backup-'), [])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
