import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import ts from 'typescript'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

function loadLocale(path) {
  const cache = new Map()
  function compile(url) {
    if (cache.has(url.href)) return cache.get(url.href)
    const source = readFileSync(url, 'utf8')
    const output = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText
    const module = { exports: {} }
    cache.set(url.href, module.exports)
    const requireLocal = (specifier) => {
      const target = new URL(specifier.endsWith('.ts') ? specifier : `${specifier}.ts`, url)
      return compile(target)
    }
    new Function('require', 'module', 'exports', output)(requireLocal, module, module.exports)
    cache.set(url.href, module.exports)
    return module.exports
  }
  return compile(new URL(path, root)).default
}

function flattenKeys(value, prefix = '') {
  return Object.entries(value).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key
    return child && typeof child === 'object' && !Array.isArray(child)
      ? flattenKeys(child, path)
      : [path]
  }).sort()
}

function placeholders(value, prefix = '') {
  return Object.entries(value).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key
    if (child && typeof child === 'object' && !Array.isArray(child)) return placeholders(child, path)
    return [[path, [...String(child).matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()]]
  })
}

test('Nuxt i18n 使用固定默认中文、无前缀路由和绝对 locale 文件', () => {
  const config = read('nuxt.config.ts')
  assert.match(config, /modules: \['@nuxtjs\/i18n'\]/)
  assert.match(config, /strategy: 'no_prefix'/)
  assert.match(config, /defaultLocale: 'zh'/)
  assert.match(config, /fallbackLocale: 'zh'/)
  assert.match(config, /detectBrowserLanguage: false/)
  assert.doesNotMatch(config, /langDir:/)
  assert.match(config, /fileURLToPath\(new URL\('\.\/app\/i18n\/locales\/zh\.ts', import\.meta\.url\)\)/)
  assert.match(config, /fileURLToPath\(new URL\('\.\/app\/i18n\/locales\/en\.ts', import\.meta\.url\)\)/)
})

test('cookie 在 SSR 与客户端初始化同一语言，切换后持久化', () => {
  const plugin = read('app/plugins/locale-cookie.ts')
  assert.match(plugin, /const LOCALE_COOKIE = 'drama_mill_locale'/)
  assert.match(plugin, /useCookie\(LOCALE_COOKIE/)
  assert.match(plugin, /defineNuxtPlugin\(\(nuxtApp\) =>/)
  assert.match(plugin, /useHead\(\{\s*title: computed\(\(\) => i18n\.t\('shell\.brand', locale\.value\)\),\s*htmlAttrs: \{ lang: locale \}/)
  assert.match(plugin, /const i18n = nuxtApp\.\$i18n/)
  assert.match(plugin, /const locale = i18n\.locale/)
  assert.doesNotMatch(plugin, /useI18n\(\)/)
  assert.match(plugin, /sameSite: 'lax'/)
  assert.match(plugin, /cookie\.value === 'en' \? 'en' : 'zh'/)
  assert.match(plugin, /if \(locale\.value !== initial\) locale\.value = initial/)
  assert.match(plugin, /watch\(locale, value => \{[\s\S]*?cookie\.value = value/)
})

test('语言切换器与登录页、全局顶栏入口保持一致', () => {
  const switcher = read('app/components/common/LocaleSwitcher.vue')
  const layout = read('app/layouts/default.vue')
  const login = read('app/pages/login.vue')
  assert.match(switcher, /v-for="item in items"/)
  assert.match(switcher, /\{ code: 'zh', short: '中' \}/)
  assert.match(switcher, /\{ code: 'en', short: 'EN' \}/)
  assert.match(switcher, /await setLocale\(code\)/)
  assert.match(layout, /<CommonLocaleSwitcher \/>\s*<UserMenu \/>/)
  assert.match(login, /<CommonLocaleSwitcher class="login-locale" \/>/)
  assert.match(login, /t\('login\.hidePassword'\)/)
  assert.match(login, /t\('login\.showPassword'\)/)
  assert.doesNotMatch(login, /显示密码|隐藏密码/)
})

test('中英文 locale 键集合与插值占位符完全对齐', async () => {
  const [zh, en] = await Promise.all([
    loadLocale('app/i18n/locales/zh.ts'),
    loadLocale('app/i18n/locales/en.ts'),
  ])
  assert.deepEqual(flattenKeys(zh), flattenKeys(en))
  assert.deepEqual(Object.fromEntries(placeholders(zh)), Object.fromEntries(placeholders(en)))
  assert.equal(zh.nav.overseas, '出海')
  assert.equal(en.nav.overseas, 'Localization')
  assert.deepEqual(Object.keys(zh.languages).sort(), ['en', 'es', 'id', 'ja', 'ko', 'ms', 'th', 'zh'])
  assert.equal(zh.shell.playground, 'Playground')
  assert.equal(en.shell.playground, 'Playground')
  assert.equal(zh.openApi.playground.title, '生成 Playground')
  assert.equal(en.openApi.playground.title, 'Generation Playground')
})

test('工作台核心导航与步骤气泡不再残留硬编码双语标签', () => {
  const definitions = read('app/composables/episode/useEpisodePipelineDefinitions.ts')
  const nav = read('app/composables/episode/useEpisodePipelineNav.ts')
  assert.match(definitions, /id: 'overseas', label: t\('nav\.overseas'\)/)
  assert.match(definitions, /key: 'overseas:desk', label: t\('nav\.overseasDesk'\)/)
  assert.match(nav, /label: stepLabels\.value\[0\]/)
  assert.match(nav, /label: stepLabels\.value\[1\]/)
  assert.doesNotMatch(nav, /label: '原始内容'|label: 'AI 改写'/)
})
