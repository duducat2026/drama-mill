const LOCALE_COOKIE = 'drama_mill_locale'

export default defineNuxtPlugin((nuxtApp) => {
  const cookie = useCookie(LOCALE_COOKIE, {
    path: '/',
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 365,
  })
  const i18n = nuxtApp.$i18n
  const locale = i18n.locale
  useHead({
    title: computed(() => i18n.t('shell.brand', locale.value)),
    htmlAttrs: { lang: locale },
  })
  const initial = cookie.value === 'en' ? 'en' : 'zh'
  if (locale.value !== initial) locale.value = initial
  watch(locale, value => {
    if (value === 'zh' || value === 'en') cookie.value = value
  })
})
