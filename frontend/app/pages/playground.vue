<template>
  <div class="pg-page">
    <header class="pg-hero">
      <div>
        <span class="pg-kicker">GENERATION DISPATCH / U7</span>
        <h1>{{ t('openApi.playground.title') }}</h1>
        <p>{{ t('openApi.playground.subtitle') }}</p>
      </div>
      <div class="pg-signal" :class="{ live: hasActiveJobs }">
        <span class="pg-signal-dot" />
        <div><strong>{{ hasActiveJobs ? t('openApi.playground.live') : t('openApi.playground.idle') }}</strong><small>{{ jobs.length }} JOBS</small></div>
      </div>
    </header>

    <div class="pg-workspace">
      <PlaygroundComposer
        v-model:kind="kind"
        :form="form"
        :model-options="modelOptions"
        :precheck="precheck"
        :precheck-expired="precheckExpired"
        :prechecking="prechecking"
        :submitting="submitting"
        :error="error"
        @precheck="runPrecheck"
        @submit="submit"
      />

      <section class="pg-ledger">
        <header class="pg-panel-head">
          <div>
            <span class="pg-kicker">{{ t('openApi.playground.ledgerKicker') }}</span>
            <h2>{{ t('openApi.playground.ledgerTitle') }}</h2>
          </div>
          <button type="button" class="pg-refresh" :disabled="loading" @click="refreshJobs">
            <RefreshCw :size="13" :class="{ 'pg-spin': loading }" /> {{ t('common.refresh') }}
          </button>
        </header>

        <div v-if="loading && !jobs.length" class="pg-empty">
          <Loader2 :size="22" class="pg-spin" />
          <p>{{ t('common.loading') }}</p>
        </div>
        <div v-else-if="!jobs.length" class="pg-empty">
          <ScanLine :size="26" />
          <strong>{{ t('openApi.playground.emptyTitle') }}</strong>
          <p>{{ t('openApi.playground.emptyHint') }}</p>
        </div>
        <div v-else class="pg-job-list">
          <PlaygroundJobCard v-for="job in jobs" :key="job.job_id" :job="job" />
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Loader2, RefreshCw, ScanLine } from 'lucide-vue-next'
import { usePlayground } from '~/composables/usePlayground'

const { t } = useI18n()
useHead({ title: 'Playground - Drama Mill' })
const {
  kind, form, modelOptions, precheck, precheckExpired, prechecking, submitting,
  error, jobs, hasActiveJobs, loading, runPrecheck, submit, refreshJobs,
} = usePlayground()
</script>

<style scoped src="~/assets/styles/open-api.css"></style>
