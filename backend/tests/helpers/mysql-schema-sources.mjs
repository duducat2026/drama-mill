/*
 * 结构测试辅助：拼接 mysql-schema 门面与全部 DDL/种子模块为一份源码。
 */
import { readFileSync } from 'node:fs'

const PARTS = [
  'mysql-schema.ts',
  'mysql-schema-content.ts',
  'mysql-schema-platform.ts',
  'mysql-schema-task-style.ts',
  'mysql-schema-tasks.ts',
  'mysql-schema-official-assets.ts',
  'mysql-schema-audio.ts',
  'mysql-schema-open-api.ts',
  'mysql-schema-overseas.ts',
  'mysql-schema-seeds.ts',
  'mysql-schema-seeds-overseas.ts',
]

/** @param backendRoot 测试文件上的 new URL('..', import.meta.url) */
export function readMysqlSchemaSources(backendRoot) {
  return PARTS
    .map(p => readFileSync(new URL(`src/db/${p}`, backendRoot), 'utf8'))
    .join('\n')
}
