import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = process.env.RELEASE_SCAN_ROOT || execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()
const listed = process.env.RELEASE_SCAN_MANIFEST
  ? fs.readFileSync(process.env.RELEASE_SCAN_MANIFEST, 'utf8')
  : execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
const files = [...new Set(listed.split('\0').filter(Boolean))].sort()
const findings = []
const requiredFiles = [
  'backend/workspace/prompts/director.md',
  'backend/workspace/prompts/extractor.md',
  'frontend/app/views/drama/episode/panels/AssetLibraryPanel.vue',
  'frontend/app/views/drama/episode/panels/SubjectDrawer.vue',
  'docker/official-assets-data.sql',
  '.github/workflows/ci.yml',
]
for (const relative of requiredFiles) {
  if (!files.includes(relative)) findings.push(`${relative}: 运行必需文件未进入候选发布集`)
}
const placeholder = /^(?:change[_-]?me|replace[_-]?me|your[_-].*|example|test|dummy|placeholder|secret|password|pass|redacted|<.*>|\*+|x+)$/i

function forbiddenFile(relative) {
  const name = path.basename(relative).toLowerCase()
  if (name === '.env' || name === '.dbpass.tmp' || name === '.rescue-historical.sh') return '真实环境或临时凭据文件'
  if (['.pem', '.key', '.p12', '.pfx', '.sqlite', '.sqlite3', '.db', '.bundle', '.dump', '.bak', '.backup', '.log'].includes(path.extname(name))) return '密钥、数据库或备份文件'
  return name.endsWith('.sql.gz') ? '备份文件' : ''
}

function placeholderCredential(value) {
  return placeholder.test(value)
    || /(?:test|fake|dummy|example|realsecret|notreal|redacted|placeholder)/i.test(value)
    || /^sk-live-[0-9a-f]+$/i.test(value)
}

const rules = [
  { name: '私钥头', pattern: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/ },
  { name: 'AWS Access Key', pattern: /\bAKIA[0-9A-Z]{16}\b/, allowPlaceholder: true },
  { name: 'GitHub Token', pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{20,255}|github_pat_[A-Za-z0-9_]{20,255})\b/, allowPlaceholder: true },
  { name: 'OpenAI 风格 Key', pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/, allowPlaceholder: true },
  { name: 'Google API Key', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/, allowPlaceholder: true },
  { name: 'GitLab Token', pattern: /\bglpat-[A-Za-z0-9_-]{20,}\b/, allowPlaceholder: true },
  { name: 'Slack Token', pattern: /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/, allowPlaceholder: true },
  { name: 'Stripe 私钥', pattern: /\bsk_live_[A-Za-z0-9]{16,}\b/, allowPlaceholder: true },
]

for (const relative of files) {
  const absolute = path.join(root, relative)
  if (!fs.existsSync(absolute)) continue
  const forbidden = forbiddenFile(relative)
  if (forbidden) {
    findings.push(`${relative}: ${forbidden}`)
    continue
  }
  const info = fs.lstatSync(absolute)
  if (info.isSymbolicLink()) {
    const target = fs.realpathSync(absolute)
    const offset = path.relative(root, target)
    if (offset.startsWith('..') || path.isAbsolute(offset)) findings.push(`${relative}: 符号链接指向仓库外`)
    continue
  }
  if (!info.isFile() || info.size > 20 * 1024 * 1024) continue
  const buffer = fs.readFileSync(absolute)
  if (buffer.includes(0)) continue
  const content = buffer.toString('utf8')
  for (const rule of rules) {
    const match = content.match(rule.pattern)
    if (match && !(rule.allowPlaceholder && placeholderCredential(match[0]))) findings.push(`${relative}: ${rule.name}`)
  }
  for (const match of content.matchAll(/(?:mysql|postgres(?:ql)?|mongodb(?:\+srv)?):\/\/[^\s/:@]+:([^\s/@]+)@([^\s/:]+)(?::[0-9]+)?\//g)) {
    const exampleHost = /(?:^|\.)example\.(?:com|org|net)$/i.test(match[2])
    const testFixture = relative.includes('/tests/') && ['127.0.0.1', 'localhost', 'host', 'db.example.com'].includes(match[2]) && match[1].length <= 32
    if (!exampleHost && !testFixture && !match[1].includes('${') && !placeholderCredential(match[1])) findings.push(`${relative}: 数据库 URL 含非占位口令`)
  }
}

if (findings.length) {
  console.error(`[release-secrets] 发现 ${findings.length} 项风险（不输出匹配值）：`)
  for (const finding of findings) console.error(`  - ${finding}`)
  process.exit(1)
}
console.log(`[release-secrets] 通过：已检查 ${files.length} 个候选文件，未发现真实凭据、私钥、数据库或备份文件。`)
