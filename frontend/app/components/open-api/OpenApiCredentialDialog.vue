<template>
  <Teleport to="body">
    <div v-if="credentials" class="overlay oa-overlay">
      <section class="dialog oa-dialog oa-credentials" role="dialog" aria-modal="true" :aria-label="t('openApi.keys.credentialTitle')">
        <header class="oa-dialog-head">
          <div><span class="pg-kicker">ONE-TIME DISCLOSURE</span><h2>{{ t('openApi.keys.credentialTitle') }}</h2></div>
          <span class="oa-seal"><KeyRound :size="18" /></span>
        </header>
        <div class="oa-dialog-body">
          <p class="oa-credential-warning"><TriangleAlert :size="16" /> {{ t('openApi.keys.credentialWarning') }}</p>
          <div class="oa-secret">
            <div><span>{{ t('openApi.keys.apiKey') }}</span><button type="button" @click="$emit('copy', credentials.api_key, t('openApi.keys.apiKey'))"><Copy :size="13" /> {{ t('openApi.keys.copy') }}</button></div>
            <code>{{ credentials.api_key }}</code>
          </div>
          <div class="oa-secret">
            <div><span>{{ t('openApi.keys.callbackSecret') }}</span><button type="button" @click="$emit('copy', credentials.callback_secret, t('openApi.keys.callbackSecret'))"><Copy :size="13" /> {{ t('openApi.keys.copy') }}</button></div>
            <code>{{ credentials.callback_secret }}</code>
          </div>
          <label class="oa-ack">
            <input v-model="acknowledged" type="checkbox" />
            <span>{{ t('openApi.keys.acknowledge') }}</span>
          </label>
        </div>
        <footer class="oa-dialog-foot">
          <button type="button" class="pg-btn is-primary" :disabled="!acknowledged" @click="$emit('close')">{{ t('openApi.keys.saved') }}</button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { Copy, KeyRound, TriangleAlert } from 'lucide-vue-next'
import type { OpenApiCredentials } from '~/api/openApi'

const props = defineProps<{ credentials: OpenApiCredentials | null }>()
defineEmits<{
  close: []
  copy: [value: string, label: string]
}>()
const { t } = useI18n()
const acknowledged = ref(false)
watch(() => props.credentials, value => { if (value) acknowledged.value = false })
</script>

<style scoped src="~/assets/styles/open-api.css"></style>
