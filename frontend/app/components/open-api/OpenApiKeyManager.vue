<template>
  <div class="settings-scroll oa-manager">
    <header class="settings-head oa-head">
      <div>
        <span class="pg-kicker">CREDENTIAL LEDGER / U7</span>
        <h2 class="settings-title">{{ t('openApi.keys.title') }}</h2>
        <p class="settings-desc">{{ t('openApi.keys.subtitle') }}</p>
      </div>
      <div class="oa-head-actions">
        <button type="button" class="pg-btn is-secondary" :disabled="loading" @click="load"><RefreshCw :size="13" :class="{ 'pg-spin': loading }" /> {{ t('common.refresh') }}</button>
        <button type="button" class="pg-btn is-primary" @click="openCreate"><Plus :size="14" /> {{ t('openApi.keys.create') }}</button>
      </div>
    </header>

    <div v-if="status" class="oa-service-state" :class="{ off: !status.enabled }">
      <ShieldCheck v-if="status.enabled" :size="18" />
      <ShieldOff v-else :size="18" />
      <div><strong>{{ status.enabled ? t('openApi.keys.enabled') : t('openApi.keys.disabled') }}</strong><p>{{ status.enabled ? t('openApi.keys.enabledHint') : t('openApi.keys.disabledHint') }}</p></div>
      <span class="oa-live-dot" :class="{ on: status.enabled }" />
    </div>
    <p v-if="error" class="pg-alert is-error oa-error">{{ error }}</p>

    <section class="oa-card">
      <header class="oa-card-head">
        <div><span class="pg-kicker">ACCESS KEYS</span><h3>{{ t('openApi.keys.listTitle') }}</h3></div>
        <span class="oa-count">{{ activeCount }} / {{ keys.length }}</span>
      </header>
      <div v-if="loading && !keys.length" class="oa-inline-empty"><Loader2 :size="16" class="pg-spin" /> {{ t('common.loading') }}</div>
      <div v-else-if="!keys.length" class="oa-inline-empty">{{ t('openApi.keys.empty') }}</div>
      <div v-else class="oa-key-list">
        <article v-for="key in keys" :key="key.id" class="oa-key-row">
          <div class="oa-key-icon"><KeyRound :size="17" /></div>
          <div class="oa-key-main">
            <div class="oa-key-title"><strong>{{ key.name }}</strong><span class="oa-key-status" :class="`is-${key.status}`">{{ t(`openApi.keyStatus.${key.status}`) }}</span></div>
            <code>{{ key.key_prefix }}••••••••</code>
            <div class="oa-key-scopes"><span v-for="scope in key.scopes" :key="scope">{{ scope }}</span></div>
          </div>
          <dl class="oa-key-policy">
            <div><dt>{{ t('openApi.keys.rateLimitShort') }}</dt><dd>{{ key.rate_limit_per_minute }}/min</dd></div>
            <div><dt>{{ t('openApi.keys.maxActiveShort') }}</dt><dd>{{ key.max_active_jobs }}</dd></div>
            <div><dt>{{ t('openApi.keys.lastUsed') }}</dt><dd>{{ formatDate(key.last_used_at) }}</dd></div>
            <div><dt>{{ t('openApi.keys.expiresAt') }}</dt><dd>{{ formatDate(key.expires_at, true) }}</dd></div>
          </dl>
          <button v-if="key.status === 'active'" type="button" class="oa-revoke" @click="askRevoke(key)"><Ban :size="13" /> {{ t('openApi.keys.revoke') }}</button>
        </article>
      </div>
    </section>

    <section class="oa-card oa-docs">
      <header class="oa-card-head">
        <div><span class="pg-kicker">INTEGRATION CONTRACT</span><h3>{{ t('openApi.keys.docsTitle') }}</h3></div>
        <a :href="status?.openapi_url || '/open/v1/openapi.json'" target="_blank" rel="noopener" class="pg-btn is-secondary"><ExternalLink :size="13" /> OpenAPI 3.1</a>
      </header>
      <p class="oa-card-desc">{{ t('openApi.keys.docsHint') }}</p>
      <pre><code>curl -X POST https://your-host/open/v1/jobs/precheck \
  -H "Authorization: Bearer dm_..." \
  -H "Content-Type: application/json" \
  -d '{"kind":"image","prompt":"A cinematic portrait","client_token":"demo-001"}'</code></pre>
    </section>

    <OpenApiCallbackEvents :events="callbackEvents" :replaying-id="replayingId" @replay="replay" />

    <OpenApiKeyForm
      :open="createOpen"
      :busy="busy"
      :can-create="canCreate"
      :form="form"
      @close="createOpen = false"
      @submit="createKey"
      @toggle-scope="toggleScope"
    />
    <OpenApiCredentialDialog :credentials="credentials" @close="credentials = null" @copy="copy" />
    <ConfirmDialog
      :open="!!revokeTarget"
      icon="warn"
      :title="t('openApi.keys.revokeTitle')"
      :message="t('openApi.keys.revokeMessage', { name: revokeTarget?.name || '' })"
      :confirm-text="t('openApi.keys.revoke')"
      :loading-text="t('openApi.keys.revoking')"
      :loading="revoking"
      @confirm="confirmRevoke"
      @cancel="revokeTarget = null"
    />
  </div>
</template>

<script setup lang="ts">
import { Ban, ExternalLink, KeyRound, Loader2, Plus, RefreshCw, ShieldCheck, ShieldOff } from 'lucide-vue-next'
import { useOpenApiKeys } from '~/composables/useOpenApiKeys'

const { t, locale } = useI18n()
const {
  status, keys, callbackEvents, credentials, revokeTarget, createOpen,
  loading, busy, revoking, replayingId, error, form, activeCount, canCreate,
  load, openCreate, toggleScope, createKey, askRevoke, confirmRevoke, copy, replay,
} = useOpenApiKeys()

function formatDate(value: string | null, optional = false) {
  if (!value) return optional ? t('openApi.keys.never') : '—'
  const date = new Date(value)
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(locale.value === 'en' ? 'en-US' : 'zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
    : '—'
}
</script>

<style scoped src="~/assets/styles/settings.css"></style>
<style scoped src="~/assets/styles/open-api.css"></style>
