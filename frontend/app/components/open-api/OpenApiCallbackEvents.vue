<template>
  <section class="oa-card oa-deadletters">
    <header class="oa-card-head">
      <div><span class="pg-kicker">OUTBOX / DEAD LETTERS</span><h3>{{ t('openApi.keys.deadLetters') }}</h3></div>
      <span class="oa-count">{{ events.length }}</span>
    </header>
    <p class="oa-card-desc">{{ t('openApi.keys.deadLettersHint') }}</p>
    <div v-if="!events.length" class="oa-inline-empty">{{ t('openApi.keys.noDeadLetters') }}</div>
    <div v-else class="oa-event-list">
      <article v-for="event in events" :key="event.event_id" class="oa-event">
        <div class="oa-event-main">
          <div><strong>{{ event.event_type }}</strong><span>{{ event.job_id.slice(0, 8) }}</span></div>
          <p>{{ event.last_error || t('openApi.keys.deliveryFailed') }}</p>
          <small>{{ event.event_id }} · {{ t('openApi.keys.attempts', { count: event.attempt_count }) }}</small>
        </div>
        <button type="button" class="pg-btn is-secondary" :disabled="!!replayingId" @click="$emit('replay', event.event_id)">
          <Loader2 v-if="replayingId === event.event_id" :size="13" class="pg-spin" />
          <RotateCw v-else :size="13" /> {{ t('openApi.keys.replay') }}
        </button>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import { Loader2, RotateCw } from 'lucide-vue-next'
import type { CallbackEvent } from '~/api/openApi'

defineProps<{ events: CallbackEvent[]; replayingId: string }>()
defineEmits<{ replay: [eventId: string] }>()
const { t } = useI18n()
</script>

<style scoped src="~/assets/styles/open-api.css"></style>
