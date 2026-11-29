/*
 * 结构测试辅助：拼接 AI 配置 CRUD、探测与生成测试路由为一份源码。
 */
import { readFileSync } from 'node:fs'

const PARTS = ['ai-config-probe.ts', 'aiConfigs.ts', 'ai-config-access.ts', 'ai-config-tests.ts']

/** @param backendRoot 测试文件上的 new URL('..', import.meta.url) */
export function readAiConfigRouteSources(backendRoot) {
  return PARTS
    .map(p => readFileSync(new URL(`src/routes/${p}`, backendRoot), 'utf8'))
    .join('\n')
}
