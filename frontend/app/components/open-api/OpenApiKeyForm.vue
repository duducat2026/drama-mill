<template>
  <Teleport to="body">
    <div v-if="open" class="overlay oa-overlay" @click.self="$emit('close')">
      <form class="dialog oa-dialog oa-key-form" @submit.prevent="$emit('submit')">
        <header class="oa-dialog-head">
          <div><span class="pg-kicker">CREDENTIAL ISSUE</span><h2>{{ t('openApi.keys.createTitle') }}</h2></div>
          <button type="button" class="oa-icon-btn" :aria-label="t('common.close')" @click="$emit('close')">×</button>
        </header>
        <div class="oa-dialog-body">
          <label class="pg-field pg-field-wide">
            <span class="pg-label">{{ t('openApi.keys.name') }} <b>*</b></span>
            <input v-model="form.name" class="pg-input" maxlength="128" :placeholder="t('openApi.keys.namePlaceholder')" autofocus />
          </label>
          <fieldset class="oa-scopes">
            <legend class="pg-label">{{ t('openApi.keys.scopes') }} <b>*</b></legend>
            <label v-for="scope in scopes" :key="scope" class="oa-scope">
              <input type="checkbox" :checked="form.scopes.includes(scope)" @change="$emit('toggle-scope', scope, ($event.target as HTMLInputElement).checked)" />
              <span><strong>{{ t(`openApi.scopes.${scope}`) }}</strong><small>{{ t(`openApi.scopeHints.${scope}`) }}</small></span>
            </label>
          </fieldset>
          <div class="oa-form-grid">
            <label class="pg-field">
              <span class="pg-label">{{ t('openApi.keys.expiresAt') }}</span>
              <input v-model="form.expires_at" class="pg-input" type="datetime-local" />
              <span class="pg-hint">{{ t('openApi.keys.expiresHint') }}</span>
            </label>
            <label class="pg-field">
              <span class="pg-label">{{ t('openApi.keys.rateLimit') }}</span>
              <input v-model.number="form.rate_limit_per_minute" class="pg-input" type="number" min="1" max="300" />
            </label>
            <label class="pg-field">
              <span class="pg-label">{{ t('openApi.keys.maxActive') }}</span>
              <input v-model.number="form.max_active_jobs" class="pg-input" type="number" min="1" max="20" />
            </label>
          </div>
          <p class="oa-note"><ShieldCheck :size="14" /> {{ t('openApi.keys.minimumScope') }}</p>
        </div>
        <footer class="oa-dialog-foot">
          <button type="button" class="pg-btn is-secondary" @click="$emit('close')">{{ t('common.cancel') }}</button>
          <button type="submit" class="pg-btn is-primary" :disabled="busy || !canCreate">
            <Loader2 v-if="busy" :size="14" class="pg-spin" /> {{ t('openApi.keys.create') }}
          </button>
        </footer>
      </form>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { Loader2, ShieldCheck } from 'lucide-vue-next'
import { OPEN_API_SCOPES } from '~/api/openApi'
import type { OpenApiScope } from '~/api/openApi'

defineProps<{
  open: boolean
  busy: boolean
  canCreate: boolean
  form: {
    name: string
    scopes: OpenApiScope[]
    expires_at: string
    rate_limit_per_minute: number
    max_active_jobs: number
  }
}>()
defineEmits<{
  close: []
  submit: []
  'toggle-scope': [scope: OpenApiScope, checked: boolean]
}>()
const { t } = useI18n()
const scopes = OPEN_API_SCOPES
</script>

<style scoped src="~/assets/styles/open-api.css"></style>
