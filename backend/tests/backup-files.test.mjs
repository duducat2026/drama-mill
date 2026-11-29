import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  assertSafeBasename,
  assertSafeTree,
  createFileArchive,
  extractFileArchive,
  fileTargets,
  validateFileArchive,
} from '../scripts/backup-files.ts'

test('文件归档支持中文与空格目录名并可完整解包', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drama-mill-archive-'))
  try {
    const source = path.join(root, '媒体 目录')
    fs.mkdirSync(path.join(source, 'nested'), { recursive: true })
    fs.writeFileSync(path.join(source, 'nested', '说明.txt'), '内容')
    const archive = path.join(root, 'files.tar.gz')
    const target = { key: 'storage', source: 'STORAGE_PATH', path: source, basename: path.basename(source) }
    createFileArchive(target, archive)
    assert.doesNotThrow(() => validateFileArchive(archive, target.basename))
    const destination = path.join(root, 'extract')
    fs.mkdirSync(destination)
    const extracted = extractFileArchive(archive, target.basename, destination)
    assert.equal(fs.readFileSync(path.join(extracted, 'nested', '说明.txt'), 'utf8'), '内容')
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('拒绝符号链接、特殊文件名与不安全目录名', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drama-mill-safe-tree-'))
  try {
    fs.writeFileSync(path.join(root, 'file.txt'), 'ok')
    fs.symlinkSync('file.txt', path.join(root, 'link.txt'))
    assert.throws(() => assertSafeTree(root), /符号链接/)
    fs.unlinkSync(path.join(root, 'link.txt'))
    fs.writeFileSync(path.join(root, 'bad\nname'), 'bad')
    assert.throws(() => assertSafeTree(root), /控制字符/)
    for (const name of ['', '.', '..', '../escape', 'dir/name', 'dir\\name', 'bad\nname']) {
      assert.throws(() => assertSafeBasename(name), /目录名不安全/)
    }
    assert.doesNotThrow(() => assertSafeBasename('媒体 目录'))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('归档校验拒绝包含符号链接的 tar 包', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drama-mill-link-archive-'))
  try {
    const source = path.join(root, 'source')
    fs.mkdirSync(source)
    fs.writeFileSync(path.join(source, 'file.txt'), 'ok')
    fs.symlinkSync('file.txt', path.join(source, 'link.txt'))
    const archive = path.join(root, 'link.tar.gz')
    const result = spawnSync('tar', ['-czf', archive, '-C', root, 'source'], { stdio: 'inherit' })
    assert.equal(result.status, 0)
    assert.throws(() => validateFileArchive(archive, 'source'), /链接或特殊文件/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('备份目标去除父目录覆盖项并保留独立外置目录', () => {
  const root = path.join(os.tmpdir(), 'drama-mill-layout')
  const targets = fileTargets({
    STORAGE_PATH: path.join(root, 'static'),
    ASSET_PATH: path.join(root, 'static', 'images'),
    VIDEO_PATH: path.join(root, 'external-videos'),
    WORKSPACE_PATH: path.join(root, 'workspace'),
  })
  assert.deepEqual(targets.map(target => target.source), ['STORAGE_PATH', 'VIDEO_PATH', 'WORKSPACE_PATH'])
  assert.deepEqual(targets.map(target => target.key), ['storage', 'extra-0', 'workspace'])
})
