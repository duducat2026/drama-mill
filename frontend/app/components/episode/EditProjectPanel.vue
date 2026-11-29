<!-- Drama Mill — U4 序列剪辑台；AGPL-3.0 licensed. -->
<template>
  <section class="u4-studio" aria-label="轻量剪辑台">
    <header class="u4-console">
      <div class="u4-console-title">
        <span class="u4-kicker">SEQUENCE EDITOR / U4</span>
        <input v-model="config.name" class="u4-project-name" maxlength="120" aria-label="工程名称" placeholder="未命名剪辑工程" />
      </div>
      <div class="u4-console-status">
        <span :class="['u4-signal', dirty && 'is-dirty']"></span>
        <span>{{ dirty ? '有未保存修改' : '工程已同步' }}</span>
        <button class="u4-btn" :disabled="loading || saving || !dirty" @click="saveProject">{{ saving ? '保存中…' : '保存工程' }}</button>
        <button class="u4-btn u4-btn-accent" :disabled="loading || rendering || !readyCount" @click="render">
          {{ rendering ? '渲染中…' : '生成编辑版 MP4' }}
        </button>
      </div>
    </header>

    <div v-if="error" class="u4-alert" role="alert">
      <span>{{ error }}</span>
      <button type="button" @click="confirmReset">重置工程</button>
    </div>

    <div v-if="loading" class="u4-loading"><span></span>正在读取剪辑工程与媒体信息…</div>
    <template v-else-if="project">
      <div class="u4-workspace">
        <aside class="u4-inspector">
          <div class="u4-inspector-block">
            <span class="u4-kicker">PROJECT SIGNAL</span>
            <div class="u4-timecode">{{ formatTime(previewDurationMs) }}</div>
            <p>{{ readyCount }} / {{ config.clips.length }} 镜参与序列</p>
          </div>
          <div class="u4-inspector-block">
            <span class="u4-kicker">TRACKS</span>
            <label class="u4-track-toggle">
              <input type="checkbox" v-model="config.subtitle_enabled" />
              <span><b>字幕轨</b><small>{{ project.subtitles.length }} 条镜内字幕</small></span>
            </label>
            <LanguageSelect v-if="config.subtitle_enabled" v-model="config.subtitle_lang" :label="t('tracks.subtitle')" />
            <label class="u4-track-toggle">
              <input type="checkbox" v-model="config.dub_enabled" />
              <span><b>配音轨</b><small>{{ project.dub_count }} 条可用旁白</small></span>
            </label>
            <LanguageSelect v-if="config.dub_enabled" v-model="config.dub_lang" :label="t('tracks.dub')" />
          </div>
          <div class="u4-inspector-block u4-inspector-notes">
            <span class="u4-kicker">NOTES</span>
            <p>数组顺序即播放顺序。转场只影响画面衔接，不压缩工程总时长。</p>
            <p>字幕与配音按 trim 和速度自动重定位。</p>
          </div>
          <div v-if="warnings.length" class="u4-warnings">
            <span class="u4-kicker">WARNINGS / {{ warnings.length }}</span>
            <ul><li v-for="warning in warnings" :key="warning">{{ warning }}</li></ul>
          </div>
          <div v-if="renderStatus" :class="['u4-render-state', `is-${renderStatus.status}`]">
            <span class="u4-kicker">RENDER JOB #{{ renderStatus.id || '—' }}</span>
            <strong>{{ renderStatus.status === 'completed' ? '成片已就绪' : renderStatus.status === 'failed' ? '渲染失败' : '正在渲染' }}</strong>
            <small v-if="renderStatus.error_msg">{{ renderStatus.error_msg }}</small>
          </div>
        </aside>

        <div class="u4-sequence">
          <div class="u4-sequence-head">
            <div><span class="u4-kicker">MAIN SEQUENCE</span><strong>镜头序列</strong></div>
            <span>{{ config.clips.length }} CLIPS · 30 FPS</span>
          </div>
          <div class="u4-ruler" aria-hidden="true"><span>00:00</span><span>25%</span><span>50%</span><span>75%</span><span>{{ formatTime(previewDurationMs) }}</span></div>
          <div v-if="timelineSegments.length" class="u4-timeline">
            <div
              v-for="segment in timelineSegments"
              :key="segment.id"
              class="u4-timeline-clip"
              :style="{ width: `${segment.width}%` }"
              :title="`#${segment.index + 1} · ${(segment.duration / 1000).toFixed(2)}s`"
            >
              <span>{{ String(segment.index + 1).padStart(2, '0') }}</span>
              <b>{{ (segment.duration / 1000).toFixed(1) }}s</b>
            </div>
          </div>
          <div v-else class="u4-timeline-empty">没有可渲染镜头</div>

          <div class="u4-clip-list">
            <EditClipRow
              v-for="(row, index) in clipRows"
              :key="row.clip.storyboard_id"
              :clip="row.clip"
              :storyboard="row.storyboard"
              :index="index"
              :total="clipRows.length"
              @update="updateClip(row.clip.storyboard_id, $event.key, $event.value)"
              @move="moveClip"
            />
          </div>
          <p v-if="!clipRows.length" class="u4-empty">当前工程还没有分镜。生成分镜视频后，重新读取会自动补入。</p>
        </div>
      </div>

      <form class="u4-export-dock" @submit.prevent="exportDraft">
        <div class="u4-export-intro">
          <span class="u4-kicker">JIANYING HANDOFF</span>
          <strong>交付到剪映继续精修</strong>
          <small>单向 ZIP · 不回读 · 不覆盖本机工程</small>
        </div>
        <div class="u4-version-switch" aria-label="剪映版本">
          <button :class="['u4-btn', exportVersion === 5 && 'is-active']" type="button" @click="exportVersion = 5">剪映 5.x</button>
          <button :class="['u4-btn', exportVersion === 6 && 'is-active']" type="button" @click="exportVersion = 6">剪映 6+</button>
        </div>
        <label class="u4-export-field u4-root-field">
          <span>本机草稿目录 / 绝对路径</span>
          <input v-model="draftRoot" required placeholder="/Users/you/Documents/JianyingPro/Composer" autocomplete="off" />
        </label>
        <label class="u4-export-field">
          <span>草稿名称</span>
          <input v-model="draftName" maxlength="80" placeholder="使用工程名称" />
        </label>
        <button class="u4-btn u4-btn-export" type="submit" :disabled="exporting || loading || !readyCount">{{ exporting ? '打包中…' : '导出草稿 ZIP' }}</button>
      </form>
    </template>
  </section>
</template>

<script setup>
import { computed, inject } from 'vue'
import { EPISODE_WB } from '~/composables/episode/workbench-context'
import { useEditProject } from '~/composables/episode/useEditProject'
import EditClipRow from '~/components/episode/EditClipRow.vue'

const props = defineProps({ epId: { type: Number, required: true } })
const { t } = useI18n()
const wb = inject(EPISODE_WB, {})
const epId = computed(() => props.epId)
const editor = useEditProject(epId, () => wb.loadExportMerges?.())
const {
  config, project, loading, saving, rendering, exporting, error, dirty, warnings, readyCount,
  previewDurationMs, timelineSegments, renderStatus, exportVersion, draftRoot, draftName,
  persist, resetProject, updateClip, moveClip, render, exportDraft, formatTime,
} = editor
const clipRows = computed(() => config.value.clips.map(clip => ({
  clip,
  storyboard: editor.storyboards.value.find(sb => sb.id === clip.storyboard_id) || {
    id: clip.storyboard_id, storyboard_number: clip.storyboard_id, title: '已删除分镜', duration_ms: 0, ready: false,
  },
})))

async function saveProject() {
  try { await persist() } catch { /* 错误已进入顶部提示，避免事件处理器产生未处理拒绝 */ }
}
function confirmReset() {
  if (window.confirm('确定重置剪辑工程？当前排序、trim、变速和声音设置将被默认值替换。')) resetProject()
}
</script>

<style src="~/assets/styles/episode/edit.css"></style>
