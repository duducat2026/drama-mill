<template>
  <div class="gen-fields">
    <ModelSelect
      :model-value="model"
      :label="t('openApi.playground.model')"
      :options="modelOptions"
      :default-label="t('canvas.defaultModel')"
      @update:model-value="$emit('update:model', $event)"
    />

    <label class="gen-field gen-wide">
      <span class="gen-label">{{ t('openApi.playground.prompt') }} <b>*</b></span>
      <textarea :value="prompt" class="gen-input gen-prompt" rows="6" maxlength="8000" :placeholder="t('openApi.playground.promptPlaceholder')" @input="$emit('update:prompt', ($event.target as HTMLTextAreaElement).value)" />
      <span class="gen-counter">{{ prompt.length }} / 8000</span>
    </label>

    <template v-if="kind === 'image'">
      <label class="gen-field">
        <span class="gen-label">{{ t('openApi.playground.size') }}</span>
        <select :value="text('size')" class="gen-input" @change="set('size', ($event.target as HTMLSelectElement).value)">
          <option value="1920x1080">1920 × 1080</option>
          <option value="1080x1920">1080 × 1920</option>
          <option value="1024x1024">1024 × 1024</option>
          <option value="1536x1024">1536 × 1024</option>
        </select>
      </label>
      <label class="gen-field gen-wide">
        <span class="gen-label">{{ t('openApi.playground.referenceImages') }}</span>
        <textarea :value="lines('reference_images')" class="gen-input gen-urls" rows="3" :placeholder="t('openApi.playground.urlListPlaceholder')" @input="set('reference_images', split(($event.target as HTMLTextAreaElement).value))" />
        <span class="gen-hint">{{ t('openApi.playground.referenceHint') }}</span>
      </label>
    </template>

    <template v-else>
      <label class="gen-field">
        <span class="gen-label">{{ t('openApi.playground.duration') }}</span>
        <input :value="number('duration', 5)" class="gen-input" type="number" min="1" max="30" step="1" @input="set('duration', Number(($event.target as HTMLInputElement).value))" />
      </label>
      <label class="gen-field">
        <span class="gen-label">{{ t('openApi.playground.aspectRatio') }}</span>
        <select :value="text('aspect_ratio')" class="gen-input" @change="set('aspect_ratio', ($event.target as HTMLSelectElement).value)">
          <option v-for="ratio in ['16:9', '9:16', '1:1', '4:3', '3:4']" :key="ratio" :value="ratio">{{ ratio }}</option>
        </select>
      </label>
      <label class="gen-field">
        <span class="gen-label">{{ t('openApi.playground.resolution') }}</span>
        <select :value="text('resolution')" class="gen-input" @change="set('resolution', ($event.target as HTMLSelectElement).value)">
          <option v-for="item in ['480p', '720p', '1080p', '2K']" :key="item" :value="item">{{ item }}</option>
        </select>
      </label>
      <label class="gen-field gen-check">
        <input :checked="params.generate_audio !== false" type="checkbox" @change="set('generate_audio', ($event.target as HTMLInputElement).checked)" />
        <span>{{ t('openApi.playground.generateAudio') }}</span>
      </label>
      <label class="gen-field gen-wide">
        <span class="gen-label">{{ t('openApi.playground.firstFrame') }}</span>
        <input :value="text('first_frame_url')" class="gen-input" type="url" placeholder="https://" @input="set('first_frame_url', ($event.target as HTMLInputElement).value)" />
      </label>
      <label class="gen-field gen-wide">
        <span class="gen-label">{{ t('openApi.playground.lastFrame') }}</span>
        <input :value="text('last_frame_url')" class="gen-input" type="url" placeholder="https://" @input="set('last_frame_url', ($event.target as HTMLInputElement).value)" />
      </label>
      <label class="gen-field gen-wide">
        <span class="gen-label">{{ t('openApi.playground.referenceImages') }}</span>
        <textarea :value="lines('reference_image_urls')" class="gen-input gen-urls" rows="2" :placeholder="t('openApi.playground.urlListPlaceholder')" @input="set('reference_image_urls', split(($event.target as HTMLTextAreaElement).value))" />
      </label>
      <label class="gen-field">
        <span class="gen-label">{{ t('openApi.playground.referenceVideos') }}</span>
        <textarea :value="lines('reference_video_urls')" class="gen-input gen-urls" rows="2" :placeholder="t('openApi.playground.urlListPlaceholder')" @input="set('reference_video_urls', split(($event.target as HTMLTextAreaElement).value))" />
      </label>
      <label class="gen-field">
        <span class="gen-label">{{ t('openApi.playground.referenceAudio') }}</span>
        <textarea :value="lines('reference_audio_urls')" class="gen-input gen-urls" rows="2" :placeholder="t('openApi.playground.urlListPlaceholder')" @input="set('reference_audio_urls', split(($event.target as HTMLTextAreaElement).value))" />
      </label>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { OpenJobKind } from '~/api/openApi'

const props = defineProps<{
  kind: OpenJobKind
  model: string
  modelOptions: Array<{ key: string; model: string; provider: string }>
  prompt: string
  params: Record<string, unknown>
}>()
const emit = defineEmits<{
  'update:model': [value: string]
  'update:prompt': [value: string]
  'update:param': [key: string, value: unknown]
}>()
const { t } = useI18n()

function text(key: string) { return typeof props.params[key] === 'string' ? props.params[key] as string : '' }
function number(key: string, fallback: number) { return typeof props.params[key] === 'number' ? props.params[key] as number : fallback }
function lines(key: string) { return Array.isArray(props.params[key]) ? (props.params[key] as unknown[]).join('\n') : '' }
function split(value: string) { return value.split('\n').map(item => item.trim()).filter(Boolean) }
function set(key: string, value: unknown) { emit('update:param', key, value) }
</script>

<style scoped src="~/assets/styles/generation-fields.css"></style>
