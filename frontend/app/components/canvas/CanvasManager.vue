<template>
  <section class="canvas-manager" aria-label="Canvas management">
    <div class="cm-head">
      <span class="cm-kicker">CANVAS INDEX / {{ String(total).padStart(2, '0') }}</span>
      <div class="cm-head-actions">
        <button type="button" class="cm-btn" :disabled="loading" @click="refresh"><RefreshCw :size="13" />{{ t('canvas.refresh') }}</button>
        <button type="button" class="cm-btn is-primary" :disabled="creating" @click="create"><Plus :size="13" />{{ t('canvas.newCanvas') }}</button>
      </div>
    </div>

    <!-- 官方教程常驻入口：所有工作室默认可见；首次打开幂等初始化自己的副本，之后复用同一份 -->
    <div class="cm-official">
      <Sparkles :size="16" />
      <div class="cm-official-copy">
        <strong>{{ t('canvas.sampleTitle') }}<span class="cm-official-badge">{{ t('canvas.exampleBadge') }}</span></strong>
        <span>{{ t('canvas.sampleDesc') }}</span>
      </div>
      <button type="button" class="cm-btn is-primary" :disabled="tutorialBusy" @click="$emit('tutorial')"><ArrowUpRight :size="13" />{{ t('canvas.openSample') }}</button>
    </div>

    <div class="cm-search">
      <Search :size="14" />
      <input v-model="keyword" type="search" maxlength="80" :placeholder="t('canvas.searchPlaceholder')" @keydown.enter="searchNow" />
      <span class="cm-total">{{ t('canvas.totalCount', { count: total }) }}</span>
    </div>

    <div v-if="error" class="cm-error">{{ error }}</div>

    <div v-if="loading && !canvases.length" class="cm-state"><Loader2 :size="18" class="cm-spin" />{{ t('canvas.loading') }}</div>
    <div v-else-if="!canvases.length" class="cm-state">
      <strong>{{ t('canvas.emptyListTitle') }}</strong>
      <span>{{ t('canvas.emptyListHint') }}</span>
      <button type="button" class="cm-btn is-primary" :disabled="tutorialBusy" @click="$emit('tutorial')"><Sparkles :size="13" />{{ t('canvas.openSample') }}</button>
    </div>
    <div v-else class="cm-table-wrap">
      <table class="cm-table">
        <thead>
          <tr>
            <th>{{ t('canvas.canvasName') }}</th>
            <th>{{ t('canvas.nodes') }}</th>
            <th>{{ t('canvas.revision') }}</th>
            <th>{{ t('canvas.updatedAt') }}</th>
            <th>{{ t('canvas.createdAt') }}</th>
            <th>{{ t('canvas.actions') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in canvases" :key="item.id">
            <td class="cm-name">
              <input v-if="renamingId === item.id" v-model="draft" class="cm-name-input" maxlength="80" :placeholder="t('canvas.namePlaceholder')" @keydown.enter="submitRename(item)" @keydown.esc="renamingId = ''" @blur="submitRename(item)" />
              <button v-else type="button" class="cm-title" :title="t('canvas.open')" @click="$emit('open', item.id)">{{ item.title }}</button>
              <span v-if="item.is_tutorial" class="cm-official-badge">{{ t('canvas.exampleBadge') }}</span>
            </td>
            <td>{{ item.node_count }}</td>
            <td>R{{ item.revision }}</td>
            <td>{{ formatTime(item.updated_at) }}</td>
            <td>{{ formatTime(item.created_at) }}</td>
            <td class="cm-row-actions">
              <button type="button" class="cm-icon-btn" :title="t('canvas.open')" @click="$emit('open', item.id)"><ArrowUpRight :size="13" /></button>
              <button type="button" class="cm-icon-btn" :disabled="busyId === item.id" :title="t('canvas.rename')" @click="beginRename(item)"><Pencil :size="13" /></button>
              <button type="button" class="cm-icon-btn is-danger" :disabled="busyId === item.id" :title="t('canvas.delete')" @click="remove(item)"><Trash2 :size="13" /></button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div v-if="total > 0" class="cm-pager">
      <button type="button" class="cm-btn" :disabled="loading || page <= 1" @click="goPage(page - 1)"><ChevronLeft :size="13" />{{ t('canvas.prevPage') }}</button>
      <span class="cm-page-of">{{ t('canvas.pageOf', { page, pages }) }}</span>
      <button type="button" class="cm-btn" :disabled="loading || page >= pages" @click="goPage(page + 1)">{{ t('canvas.nextPage') }}<ChevronRight :size="13" /></button>
      <label class="cm-size">
        <span>{{ t('canvas.pageSize') }}</span>
        <select :value="pageSize" @change="setPageSize(Number(($event.target as HTMLSelectElement).value))">
          <option v-for="size in [10, 20, 50]" :key="size" :value="size">{{ size }}</option>
        </select>
      </label>
    </div>

    <CanvasConfirmDialog
      :open="!!pendingDelete"
      :title="t('canvas.deleteDialogTitle')"
      :message="t('canvas.deleteDialogMessage', { title: pendingDelete?.title || '' })"
      :confirm-text="t('canvas.deleteAction')"
      :loading="!!busyId"
      @confirm="confirmRemove"
      @cancel="pendingDelete = null"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowUpRight, ChevronLeft, ChevronRight, Loader2, Pencil, Plus, RefreshCw, Search, Sparkles, Trash2 } from 'lucide-vue-next'
import { canvasAPI } from '~/api/canvas'
import type { CanvasSummary } from '~/types/canvas'

defineProps<{ tutorialBusy?: boolean }>()
const emit = defineEmits<{ open: [id: string]; tutorial: [] }>()
const { t } = useI18n()
const canvases = ref<CanvasSummary[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = ref(20)
const keyword = ref('')
const loading = ref(false)
const creating = ref(false)
const error = ref('')
const renamingId = ref('')
const draft = ref('')
const busyId = ref('')
const pendingDelete = ref<CanvasSummary | null>(null)
let searchTimer: ReturnType<typeof setTimeout> | null = null

const pages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))

function messageOf(err: unknown, fallback: string) {
  return err instanceof Error && err.message ? err.message : fallback
}
function formatTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}
async function refresh() {
  loading.value = true
  error.value = ''
  try {
    const result = await canvasAPI.list({ page: page.value, pageSize: pageSize.value, keyword: keyword.value })
    canvases.value = result.items
    total.value = result.total
    if (page.value > pages.value) page.value = pages.value
  } catch (err) { error.value = messageOf(err, t('canvas.listLoadFailed')) }
  finally { loading.value = false }
}
function searchNow() {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = null
  page.value = 1
  void refresh()
}
function goPage(next: number) {
  page.value = Math.max(1, Math.min(pages.value, next))
  void refresh()
}
function setPageSize(size: number) {
  pageSize.value = size
  page.value = 1
  void refresh()
}
async function create() {
  creating.value = true
  error.value = ''
  try {
    const detail = await canvasAPI.create(t('canvas.defaultTitle'))
    emit('open', detail.id)
  } catch (err) { error.value = messageOf(err, t('canvas.createFailed')) }
  finally { creating.value = false }
}
async function beginRename(item: CanvasSummary) {
  renamingId.value = item.id
  draft.value = item.title
  await nextTick()
  const input = document.querySelector<HTMLInputElement>('.cm-name-input')
  input?.focus()
  input?.select()
}
async function submitRename(item: CanvasSummary) {
  if (renamingId.value !== item.id) return
  renamingId.value = ''
  const name = draft.value.trim()
  if (!name || name === item.title) return
  busyId.value = item.id
  error.value = ''
  try {
    const detail = await canvasAPI.rename(item.id, item.revision, name)
    const index = canvases.value.findIndex(row => row.id === item.id)
    if (index >= 0) canvases.value[index] = { ...canvases.value[index], title: detail.title, revision: detail.revision, updated_at: detail.updated_at }
  } catch (err) { error.value = messageOf(err, t('canvas.renameFailed')) }
  finally { busyId.value = '' }
}
// 删除走画布风格确认浮层：先选目标，确认后才发请求；取消/ESC 直接关闭
function remove(item: CanvasSummary) {
  pendingDelete.value = item
}
async function confirmRemove() {
  const item = pendingDelete.value
  if (!item || busyId.value) return
  busyId.value = item.id
  error.value = ''
  try {
    await canvasAPI.remove(item.id, item.revision)
    total.value = Math.max(0, total.value - 1)
    pendingDelete.value = null
    await refresh()
  } catch (err) { error.value = messageOf(err, t('canvas.deleteFailed')); pendingDelete.value = null }
  finally { busyId.value = '' }
}
watch(keyword, () => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => { page.value = 1; void refresh() }, 300)
})
onMounted(refresh)
onBeforeUnmount(() => { if (searchTimer) clearTimeout(searchTimer) })
</script>

<style scoped src="~/assets/styles/canvas-manager.css"></style>