/*
 * 结构测试辅助：拼接 schema 门面与全部业务 schema 模块为一份源码。
 */
import { readFileSync } from 'node:fs'

const PARTS = [
  'schema.ts', 'schema-content.ts', 'schema-config.ts', 'schema-tasks.ts',
  'schema-catalog.ts', 'schema-subjects.ts', 'schema-audio.ts',
  'schema-overseas.ts', 'schema-open-api.ts',
]

/** @param backendRoot 测试文件上的 new URL('..', import.meta.url) */
export function readSchemaSources(backendRoot) {
  return PARTS
    .map(p => readFileSync(new URL(`src/db/${p}`, backendRoot), 'utf8'))
    .join('\n')
}
