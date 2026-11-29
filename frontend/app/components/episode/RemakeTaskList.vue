<template>
  <div class="u5-task-list">
    <div v-if="loading" class="u5-loading"><span></span>{{ t('common.loading') }}</div>
    <div v-else-if="!tasks.length" class="u5-empty">{{ t('overseas.remake.noTasks') }}</div>
    <article v-for="task in tasks" :key="task.id" class="u5-remake-task">
      <div class="u5-remake-task-head">
        <span :class="['u5-badge', `is-${task.status}`]">{{ statusLabel(task.status) }}</span>
        <strong>REMAKE #{{ task.id }}</strong>
        <span v-if="task.target_lang" class="u5-badge">{{ t(`languages.${task.target_lang}`) }}</span>
        <span v-if="task.style_value" class="u5-badge">{{ task.style_value }}</span>
      </div>
      <div class="u5-remake-task-meta">
        <span>{{ task.provider || '—' }} / {{ task.model || '—' }}</span>
        <span>{{ t('overseas.remake.taskProgress', { completed: task.progress?.completed ?? 0, total: task.progress?.total ?? task.children.length }) }}</span>
        <span v-if="task.summary">· {{ task.summary.failed }} {{ t('status.failed') }}</span>
      </div>
      <div class="u5-progress"><span :style="{ width: `${progressPercent(task)}%` }"></span></div>
      <p v-if="task.error_msg" class="u5-task-error">{{ task.error_msg }}</p>
      <ul v-if="task.failures?.length" class="u5-task-failures">
        <li v-for="failure in task.failures" :key="`${failure.storyboard_id}-${failure.task_id}`">#{{ shotNumberOf(failure.storyboard_id) }} · {{ failure.error }}</li>
      </ul>
      <div v-if="task.children.length" class="u5-child-list">
        <article v-for="child in task.children" :key="child.id" class="u5-child">
          <div class="u5-child-head">
            <strong>SHOT {{ shotNumberOf(child.storyboard_id) }}</strong>
            <span :class="['u5-badge', `is-${child.status}`]">{{ statusLabel(child.status) }}</span>
            <span v-if="child.applied" class="u5-badge is-completed">{{ t('overseas.remake.applied') }}</span>
            <span v-else class="u5-badge">{{ t('overseas.remake.notApplied') }}</span>
            <span>#{{ child.id }} · {{ child.provider || '—' }} / {{ child.model || '—' }}</span>
          </div>
          <p v-if="child.error_msg" class="u5-task-error">{{ child.error_msg }}</p>
          <div class="u5-video-compare">
            <figure>
              <video v-if="child.source_video_url" :src="mediaUrl(child.source_video_url)" controls preload="metadata"></video>
              <div v-else class="u5-video-empty">{{ t('overseas.remake.sourceVideo') }}</div>
              <figcaption>{{ t('overseas.remake.sourceVideo') }}</figcaption>
            </figure>
            <figure>
              <video v-if="child.new_video_url" :src="mediaUrl(child.new_video_url)" controls preload="metadata"></video>
              <div v-else class="u5-video-empty">{{ t('overseas.remake.newVideo') }}</div>
              <figcaption>{{ t('overseas.remake.newVideo') }}</figcaption>
            </figure>
          </div>
          <div class="u5-child-actions">
            <button class="u5-btn" :disabled="!child.can_restore || changingId === child.id" @click="emit('change', child, true)">
              <RotateCcw :size="12" /> {{ t('common.restore') }}
            </button>
            <button class="u5-btn u5-btn-accent" :disabled="!child.can_apply || changingId === child.id" @click="emit('change', child, false)">
              <Check :size="12" /> {{ t('overseas.remake.applyVideo') }}
            </button>
          </div>
        </article>
      </div>
    </article>
  </div>
</template>

<script setup>
import { Check, RotateCcw } from 'lucide-vue-next'
import { mediaUrl } from '~/utils/media-url'

const props = defineProps({
  tasks: { type: Array, required: true },
  storyboards: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  changingId: { type: Number, default: 0 },
})
defineEmits(['change'])
const { t } = useI18n()

function statusLabel(status) {
  const key = `status.${status}`
  const translated = t(key)
  return translated === key ? status : translated
}
function shotNumberOf(id) {
  const storyboard = propsStoryboard(id)
  return storyboard?.storyboard_number || storyboard?.storyboardNumber || id || '—'
}
function propsStoryboard(id) {
  return props.storyboards.find(row => row.id === id)
}
function progressPercent(task) {
  const total = task.progress?.total || task.children.length || 0
  return total ? Math.min(100, (task.progress?.completed || 0) / total * 100) : 0
}
</script>

<style scoped src="~/assets/styles/episode/overseas.css"></style>
