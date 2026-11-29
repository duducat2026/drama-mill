<template>
  <div class="locale-switcher" role="group" :aria-label="t('login.language')">
    <Globe2 :size="13" :stroke-width="1.8" aria-hidden="true" />
    <button
      v-for="item in items"
      :key="item.code"
      type="button"
      :class="{ active: locale === item.code }"
      :aria-pressed="locale === item.code"
      @click="choose(item.code)"
    >
      {{ item.short }}
    </button>
  </div>
</template>

<script setup>
import { Globe2 } from 'lucide-vue-next'

const { locale, setLocale } = useI18n()
const { t } = useI18n()
const items = [
  { code: 'zh', short: '中' },
  { code: 'en', short: 'EN' },
]

async function choose(code) {
  if (code !== locale.value) await setLocale(code)
}
</script>

<style scoped>
.locale-switcher {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  height: 28px;
  padding: 2px 3px 2px 6px;
  color: var(--text-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: rgba(255, 255, 255, 0.62);
}
.locale-switcher button {
  min-width: 25px;
  height: 21px;
  padding: 0 5px;
  color: var(--text-3);
  border: 0;
  border-radius: 99px;
  background: transparent;
  font: 700 10px/1 var(--font-mono, monospace);
  cursor: pointer;
}
.locale-switcher button.active {
  color: #fff;
  background: var(--text-0);
}
.locale-switcher button:focus-visible {
  outline: 2px solid var(--action-primary);
  outline-offset: 1px;
}
</style>
