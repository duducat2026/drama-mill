<template>
  <label class="language-select">
    <span v-if="label" class="language-select-label">{{ label }}</span>
    <select
      :value="modelValue"
      :disabled="disabled"
      :aria-label="label || t('common.target')"
      @change="emit('update:modelValue', $event.target.value)"
    >
      <option v-if="includeSource" value="source">{{ t('tracks.source') }}</option>
      <option v-for="code in options" :key="code" :value="code">{{ t(`languages.${code}`) }}</option>
    </select>
  </label>
</template>

<script setup>
import { computed } from 'vue'
import { TARGET_LANGUAGE_CODES } from '~/utils/languages'

const props = defineProps({
  modelValue: { type: String, required: true },
  label: { type: String, default: '' },
  includeSource: { type: Boolean, default: true },
  disabled: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])
const { t } = useI18n()
const options = computed(() => TARGET_LANGUAGE_CODES)
</script>

<style scoped>
.language-select {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.language-select-label {
  color: var(--text-3);
  font-size: 11px;
  white-space: nowrap;
}
.language-select select {
  min-width: 126px;
  height: 30px;
  padding: 0 28px 0 9px;
  color: var(--text-1);
  border: 1px solid var(--border);
  border-radius: 7px;
  outline: none;
  background: var(--bg-1);
  font: inherit;
  font-size: 12px;
}
.language-select select:focus-visible {
  border-color: var(--action-primary);
  box-shadow: 0 0 0 3px var(--button-focus);
}
.language-select select:disabled { opacity: 0.5; cursor: not-allowed; }
</style>
