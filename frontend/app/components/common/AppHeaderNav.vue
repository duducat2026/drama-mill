<template>
  <nav class="header-nav" :aria-label="t('shell.navigation')">
    <NuxtLink to="/" class="nav-link" :class="{ active: route.path === '/' }">
      <LayoutGrid :size="15" :stroke-width="1.8" />
      <span>{{ t('shell.projects') }}</span>
    </NuxtLink>
    <NuxtLink to="/agent" class="nav-link" :class="{ active: route.path === '/agent' }">
      <Wand2 :size="15" :stroke-width="1.8" />
      <span>{{ t('shell.agent') }}</span>
    </NuxtLink>
    <NuxtLink to="/novels" class="nav-link" :class="{ active: route.path.startsWith('/novels') }">
      <BookOpen :size="15" :stroke-width="1.8" />
      <span>{{ t('shell.novels') }}</span>
    </NuxtLink>
    <NuxtLink to="/cloud-queue" class="nav-link" :class="{ active: route.path === '/cloud-queue' }">
      <ListOrdered :size="15" :stroke-width="1.8" />
      <span>{{ t('shell.queue') }}</span>
    </NuxtLink>
    <NuxtLink to="/playground" class="nav-link" :class="{ active: route.path.startsWith('/playground') }">
      <SquareTerminal :size="15" :stroke-width="1.8" />
      <span>{{ t('shell.playground') }}</span>
    </NuxtLink>
    <NuxtLink to="/settings" class="nav-link" :class="{ active: route.path === '/settings' || route.path.startsWith('/settings/') }">
      <Settings :size="15" :stroke-width="1.8" />
      <span>{{ t('shell.settings') }}</span>
    </NuxtLink>
  </nav>
</template>

<script setup lang="ts">
import { BookOpen, LayoutGrid, ListOrdered, Settings, SquareTerminal, Wand2 } from 'lucide-vue-next'

const route = useRoute()
const { t } = useI18n()
</script>

<style scoped>
.header-nav {
  display: flex;
  gap: 2px;
  padding: 3px;
  border-radius: var(--radius-pill);
  background: rgba(0,0,0,0.05);
}
.nav-link {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 16px;
  border: none;
  border-radius: var(--radius-pill);
  font-size: 13px;
  font-weight: 600;
  line-height: 1;
  color: var(--text-2);
  text-decoration: none;
  transition: all 0.18s var(--ease-out);
}
.nav-link:hover { color: var(--text-0); }
.nav-link.active {
  background: #fff;
  color: var(--text-0);
  box-shadow: 0 1px 4px rgba(0,0,0,0.1);
}
.nav-link:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3.5px var(--button-focus);
}
</style>
