<!--
  Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
  Copyright (C) 2026 Drama Mill <52859273@qq.com>

  This program is free software: you can redistribute it and/or modify
  it under the terms of the GNU Affero General Public License as published by
  the Free Software Foundation, either version 3 of the License, or
  (at your option) any later version.

  This program is distributed in the hope that it will be useful,
  but WITHOUT ANY WARRANTY; without even the implied warranty of
  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
  GNU Affero General Public License for more details.

  You should have received a copy of the GNU Affero General Public License
  along with this program.  If not, see <https://www.gnu.org/licenses/>.
-->

<template>
  <div class="login-shell">
    <div class="login-card">
      <div class="login-brand">
        <div class="login-mark">
          <img v-if="showBrandImage" :src="brandLogo" :alt="t('login.title')" class="login-logo" @error="showBrandImage = false" />
          <span v-else>剧</span>
        </div>
        <div>
          <div class="login-title">{{ t('login.title') }}</div>
          <div class="login-sub">{{ t('login.subtitle') }}</div>
        </div>
        <CommonLocaleSwitcher class="login-locale" />
      </div>

      <form class="login-form" @submit.prevent="submit">
        <label class="login-label">{{ t('login.username') }}</label>
        <input v-model="username" class="input" type="text" :placeholder="t('login.usernamePlaceholder')" autocomplete="username" required />
        <label class="login-label">{{ t('login.password') }}</label>
        <div class="login-pwd">
          <input
            v-model="password"
            class="input"
            :type="showPassword ? 'text' : 'password'"
            :placeholder="t('login.passwordPlaceholder')" autocomplete="current-password" required
          />
          <button
            type="button" class="login-pwd-toggle"
            :title="showPassword ? t('login.hidePassword') : t('login.showPassword')"
            :aria-label="showPassword ? t('login.hidePassword') : t('login.showPassword')" @click="showPassword = !showPassword"
          >
            <EyeOff v-if="showPassword" :size="15" />
            <Eye v-else :size="15" />
          </button>
        </div>
        <div v-if="error" class="login-error">{{ error }}</div>
        <button class="btn btn-primary login-btn" type="submit" :disabled="loading">
          {{ loading ? t('login.loading') : t('login.submit') }}
        </button>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import brandLogo from '~/assets/drama-mill-logo-128.png'
import { Eye, EyeOff } from 'lucide-vue-next'

definePageMeta({ layout: false })

const showBrandImage = ref(true)
const { t } = useI18n()
const route = useRoute()
const { login, isLoggedIn, user, fetchMe } = useAuth()
const username = ref('')
const password = ref('')
// 密码明文/密文切换（仅影响输入框显示，不改变提交值）
const showPassword = ref(false)
const error = ref('')
const loading = ref(false)

// 仅接受站内相对路径，拒绝 //evil.example 与登录页自跳转，避免开放重定向。
function landingPath(me) {
  const target = route.query.redirect
  if (typeof target === 'string' && target.startsWith('/') && !target.startsWith('//') && !target.startsWith('/login')) return target
  return me?.role === 'admin' ? '/admin/panel' : '/'
}

// 已登录直接进对应工作区：管理员进管理后台，普通用户回短剧工坊
onMounted(async () => {
  if (!isLoggedIn.value) return
  const me = user.value || await fetchMe()
  navigateTo(landingPath(me))
})

async function submit() {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    const me = await login(username.value.trim(), password.value)
    navigateTo(landingPath(me))
  } catch (e: any) {
    error.value = e?.message || t('login.failed')
  } finally {
    loading.value = false
  }
}
</script>

<style scoped>
.login-shell {
  min-height: 100vh;
  display: flex; align-items: center; justify-content: center;
  background: var(--bg-base);
  padding: 24px;
}
.login-card {
  width: 380px; max-width: 100%;
  padding: 36px 32px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 16px;
  box-shadow: 0 12px 40px rgba(0,0,0,0.08);
}
.login-brand { display: flex; align-items: center; gap: 12px; margin-bottom: 28px; }
.login-locale { margin-left: auto; }
.login-mark {
  width: 42px; height: 42px;
  display: flex; align-items: center; justify-content: center;
  background: var(--text-0); color: #fff;
  font-size: 19px; font-weight: 700;
  border-radius: 12px;
  overflow: hidden;
}
.login-logo {
  width: 100%; height: 100%;
  object-fit: cover;
  display: block;
}
.login-title { font-size: 17px; font-weight: 700; color: var(--text-0); }
.login-sub { font-size: 12px; color: var(--text-3); margin-top: 2px; }
.login-form { display: flex; flex-direction: column; }
.login-label { font-size: 12.5px; font-weight: 600; color: var(--text-1); margin: 12px 0 6px; }
/* 密码显示/隐藏切换 */
.login-pwd { position: relative; }
.login-pwd .input { padding-right: 34px; }
.login-pwd-toggle {
  position: absolute; right: 5px; top: 50%; transform: translateY(-50%);
  display: inline-flex; align-items: center; justify-content: center;
  width: 26px; height: 26px; padding: 0; border: none; border-radius: var(--radius);
  background: transparent; color: var(--text-3); cursor: pointer;
  transition: background 0.14s var(--ease-out), color 0.14s var(--ease-out);
}
.login-pwd-toggle:hover { background: var(--bg-2); color: var(--text-0); }
.login-pwd-toggle:focus-visible { outline: none; box-shadow: 0 0 0 3.5px var(--button-focus); }
.login-error {
  margin-top: 12px; padding: 8px 12px;
  font-size: 12.5px; color: var(--action-danger);
  background: var(--action-danger-bg);
  border-radius: var(--radius);
}
.login-btn { margin-top: 20px; min-height: 40px; width: 100%; }
</style>
