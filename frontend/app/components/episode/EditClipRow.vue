<!-- Drama Mill — U4 单镜工程行；AGPL-3.0 licensed. -->
<template>
  <article :class="['u4-clip', { 'is-off': !clip.enabled, 'is-missing': !storyboard.ready }]">
    <div class="u4-clip-index" aria-hidden="true">{{ String(index + 1).padStart(2, '0') }}</div>
    <div class="u4-clip-thumb">
      <video v-if="storyboard.ready" :src="'/' + storyboard.video_path" preload="metadata" muted playsinline />
      <span v-else>NO SIGNAL</span>
      <b>{{ sourceDuration }}s</b>
    </div>
    <div class="u4-clip-main">
      <div class="u4-clip-heading">
        <div>
          <span class="u4-eyebrow">SHOT {{ String(storyboard.storyboard_number || index + 1).padStart(2, '0') }}</span>
          <h4>{{ storyboard.title || storyboard.description || `分镜 ${storyboard.id}` }}</h4>
        </div>
        <div class="u4-clip-order">
          <button class="u4-icon-btn" :disabled="index === 0" title="向前移动" aria-label="向前移动" @click="$emit('move', clip.storyboard_id, -1)">↑</button>
          <button class="u4-icon-btn" :disabled="index === total - 1" title="向后移动" aria-label="向后移动" @click="$emit('move', clip.storyboard_id, 1)">↓</button>
        </div>
        <label class="u4-switch">
          <input type="checkbox" :checked="clip.enabled" @change="$emit('update', { key: 'enabled', value: $event.target.checked })" />
          <span></span>
          {{ clip.enabled ? '启用' : '禁用' }}
        </label>
      </div>

      <div class="u4-clip-primary">
        <label class="u4-field">
          <span>入点 / ms</span>
          <input type="number" min="0" :max="Math.max(0, sourceDuration - 1)" step="100" :value="clip.trim_in_ms" @input="emitNumber('trim_in_ms', $event)" />
        </label>
        <label class="u4-field">
          <span>出点 / ms</span>
          <input type="number" :min="clip.trim_in_ms + 1" :max="sourceDuration" step="100" :value="clip.trim_out_ms ?? sourceDuration" @input="emitNumber('trim_out_ms', $event)" />
        </label>
        <label class="u4-field">
          <span>速度</span>
          <select :value="clip.speed" @change="$emit('update', { key: 'speed', value: Number($event.target.value) })">
            <option v-for="speed in speeds" :key="speed" :value="speed">{{ speed }}×</option>
          </select>
        </label>
        <div class="u4-clip-readout">
          <span>OUTPUT</span>
          <strong>{{ (outputDuration / 1000).toFixed(2) }}s</strong>
          <button type="button" @click="$emit('update', { key: 'trim_in_ms', value: 0 }); $emit('update', { key: 'trim_out_ms', value: null })">重置入出点</button>
        </div>
      </div>

      <details class="u4-clip-details">
        <summary>声音包络 <span>{{ clip.volume.toFixed(2) }} → {{ clip.volume_end.toFixed(2) }}</span> / 淡入淡出 / 转场</summary>
        <div class="u4-clip-secondary">
          <label class="u4-range-field">
            <span>起始音量 <b>{{ clip.volume.toFixed(2) }}</b></span>
            <input type="range" min="0" max="2" step="0.05" :value="clip.volume" @input="$emit('update', { key: 'volume', value: Number($event.target.value) })" />
          </label>
          <label class="u4-range-field">
            <span>结束音量 <b>{{ clip.volume_end.toFixed(2) }}</b></span>
            <input type="range" min="0" max="2" step="0.05" :value="clip.volume_end" @input="$emit('update', { key: 'volume_end', value: Number($event.target.value) })" />
          </label>
          <label class="u4-field">
            <span>淡入 / ms</span>
            <input type="number" min="0" max="5000" step="100" :value="clip.fade_in_ms" @input="emitNumber('fade_in_ms', $event)" />
          </label>
          <label class="u4-field">
            <span>淡出 / ms</span>
            <input type="number" min="0" max="5000" step="100" :value="clip.fade_out_ms" @input="emitNumber('fade_out_ms', $event)" />
          </label>
          <label class="u4-field u4-field-wide">
            <span>接下一镜转场</span>
            <select :disabled="isLast" :value="clip.transition_to_next" @change="updateTransition($event.target.value)">
              <option value="none">{{ isLast ? '片尾 · 无转场' : '无转场' }}</option>
              <option value="dissolve">叠化</option>
              <option value="fade_black">闪黑</option>
              <option value="fade_white">闪白</option>
              <option value="wipe_left">向左擦除</option>
              <option value="wipe_right">向右擦除</option>
            </select>
          </label>
          <label v-if="clip.transition_to_next !== 'none' && !isLast" class="u4-field">
            <span>转场 / ms</span>
            <input type="number" min="100" max="3000" step="100" :value="clip.transition_ms" @input="emitNumber('transition_ms', $event)" />
          </label>
        </div>
      </details>
      <p v-if="!storyboard.ready" class="u4-clip-error">{{ storyboard.error || '视频尚未就绪，导出时将跳过该镜' }}</p>
    </div>
  </article>
</template>

<script setup>
const props = defineProps({
  clip: { type: Object, required: true },
  storyboard: { type: Object, required: true },
  index: { type: Number, required: true },
  total: { type: Number, required: true },
})
const emit = defineEmits(['update', 'move'])
const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2]
const sourceDuration = computed(() => Math.max(0, Math.round(props.storyboard.duration_ms || 0)))
const sourceOut = computed(() => props.clip.trim_out_ms ?? sourceDuration.value)
const outputDuration = computed(() => Math.max(0, sourceOut.value - props.clip.trim_in_ms) / props.clip.speed)
const isLast = computed(() => props.index === props.total - 1)

function emitNumber(key, event) {
  emit('update', { key, value: Math.round(Number(event.target.value) || 0) })
}
function updateTransition(value) {
  emit('update', { key: 'transition_to_next', value })
  emit('update', { key: 'transition_ms', value: value === 'none' ? 0 : Math.max(100, props.clip.transition_ms || 500) })
}
</script>
