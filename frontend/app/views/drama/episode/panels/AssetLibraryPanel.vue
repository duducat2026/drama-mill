<!--
  Drama Mill — U2 三层主体资产库面板（我的主体 / 官方主体 / 项目资产）
  AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
-->
<template>
  <section class="al-card">
    <div class="al-head">
      <div class="al-tabs">
        <button
          v-for="t in SCOPES"
          :key="t.value"
          class="al-tab"
          :class="{ 'al-tab--on': scope === t.value }"
          @click="switchScope(t.value)"
        >{{ t.label }}</button>
      </div>
      <span class="al-subtitle">{{ scopeSubtitle }}</span>
      <div class="ml-auto flex gap-1">
        <button class="btn btn-sm" :class="{ 'btn-primary': trash }" @click="toggleTrash">回收站</button>
        <button class="btn btn-sm" @click="load()"><RefreshCw :size="11" /></button>
      </div>
    </div>

    <div v-if="trash" class="al-trash-tip">已删除主体保留 30 天，可恢复或彻底删除</div>

    <div class="al-filters">
      <input
        v-model="q"
        class="al-search"
        type="text"
        placeholder="搜索名称、描述、提示词，角色/场景/道具一起找"
        @keydown.enter="reload(1)"
      />
      <select v-model="type" class="al-select" @change="reload(1)">
        <option value="all">全部类型</option>
        <option value="character">角色</option>
        <option value="scene">场景</option>
        <option value="prop">道具</option>
      </select>
      <select v-if="scope === 'subject'" v-model="folder" class="al-select" @change="reload(1)">
        <option value="">全部文件夹</option>
        <option v-for="f in folders" :key="f" :value="f">{{ f }}</option>
      </select>
    </div>

    <div v-if="loading" class="al-loading"><Loader2 :size="16" class="animate-spin" /> 加载中…</div>
    <div v-else-if="!items.length" class="al-empty">
      <template v-if="scope === 'subject' && !trash">还没有主体，从项目里「存为主体」，或直接挑一个官方主体开始创作</template>
      <template v-else-if="scope === 'official'">官方主体暂无内容，稍后再来看看</template>
      <template v-else-if="scope === 'project'">本项目还没有资产，先在上方提取资产</template>
      <template v-else>回收站是空的</template>
    </div>
    <div v-else class="al-grid">
      <article v-for="it in items" :key="`${it.assetType}-${it.id}`" class="al-item" :class="`al-item--${it.layer}`">
        <div class="al-thumb" @click="openDetail(it)">
          <img v-if="imgOf(it)" :src="imgOf(it)" loading="lazy" :alt="it.name" />
          <div v-else class="al-thumb-empty">{{ typeLabel(it.assetType) }}</div>
          <span class="al-layer">{{ layerLabel(it) }}</span>
        </div>
        <div class="al-meta">
          <strong class="al-name" :title="it.description || ''">{{ it.name }}</strong>
          <span class="al-dims">{{ typeLabel(it.assetType) }}<template v-if="it.style_count"> · 造型 {{ it.style_count }}</template></span>
        </div>
        <div class="al-actions">
          <template v-if="trash">
            <button class="btn btn-sm" @click="doRestore(it)">恢复</button>
            <button class="btn btn-sm btn-danger" @click="doPurge(it)">彻底删除</button>
          </template>
          <template v-else-if="it.layer === 'project'">
            <button
              class="btn btn-sm"
              :disabled="savingId === it.id"
              title="存为主体（后续作品可复用此形象）"
              @click="doSaveAsSubject(it)"
            >{{ savingId === it.id ? '保存中…' : '存为主体' }}</button>
          </template>
          <template v-else>
            <button v-if="dramaId" class="btn btn-sm btn-primary" :disabled="importingId === it.id" title="引入本项目（不复制，仅引用）" @click="doImport(it)">
              {{ importingId === it.id ? '引入中…' : '引入本项目' }}
            </button>
            <button v-if="it.layer === 'subject'" class="btn btn-sm" @click="openDetail(it)">详情</button>
            <button v-if="it.layer === 'subject'" class="btn btn-sm btn-ghost" title="移入回收站" @click="doDelete(it)"><X :size="11" /></button>
          </template>
        </div>
      </article>
    </div>

    <div v-if="total > PAGE_SIZE" class="al-pager">
      <button class="btn btn-sm" :disabled="page <= 1" @click="reload(page - 1)">上一页</button>
      <span class="mono dim">{{ page }} / {{ Math.ceil(total / PAGE_SIZE) }} · 共 {{ total }} 个</span>
      <button class="btn btn-sm" :disabled="page >= Math.ceil(total / PAGE_SIZE)" @click="reload(page + 1)">下一页</button>
    </div>

    <SubjectDrawer v-if="detail" :item="detail" @close="detail = null" />
  </section>
</template>

<script setup>
import { subjectAPI } from '~/composables/useApi'
import SubjectDrawer from './SubjectDrawer.vue'
import { Loader2, RefreshCw, X } from 'lucide-vue-next'

const props = defineProps({ dramaId: { type: Number, default: 0 } })
const emit = defineEmits(['imported'])

const PAGE_SIZE = 12
const SCOPES = [
  { value: 'subject', label: '我的主体' },
  { value: 'official', label: '官方主体' },
  { value: 'project', label: '项目资产' },
]
const TYPE_LABELS = { character: '角色', scene: '场景', prop: '道具' }

const scope = ref('subject')
const type = ref('all')
const q = ref('')
const folder = ref('')
const trash = ref(false)
const page = ref(1)
const items = ref([])
const total = ref(0)
const folders = ref([])
const loading = ref(false)
const importingId = ref(0)
const savingId = ref(0)
const detail = ref(null)

const scopeSubtitle = computed(() => {
  if (scope.value === 'official') return '平台精选角色与场景，引入项目即可使用，形象跨剧一致'
  return ''
})

function typeLabel(t) { return TYPE_LABELS[t] || t }
function layerLabel(it) {
  if (it.layer === 'official') return '官方'
  if (it.layer === 'project') return '本项目'
  return trash.value ? '已删除' : '我的主体'
}
function imgOf(it) {
  const raw = it.imageUrl || it.localPath || ''
  if (!raw) return ''
  return raw.startsWith('/') ? raw : `/${raw.replace(/^\/+/, '')}`
}

async function load() {
  loading.value = true
  try {
    const res = await subjectAPI.library({
      scope: scope.value, type: type.value, q: q.value, folder: folder.value,
      trash: trash.value, page: page.value, pageSize: PAGE_SIZE,
    })
    items.value = res?.items || []
    total.value = res?.total || 0
  } catch (e) {
    items.value = []
    total.value = 0
  } finally {
    loading.value = false
  }
}

function reload(p = 1) { page.value = p; load() }
function switchScope(v) {
  if (scope.value === v) return
  scope.value = v
  trash.value = false
  folder.value = ''
  reload(1)
  if (v === 'subject') loadFolders()
}
function toggleTrash() {
  trash.value = !trash.value
  reload(1)
}
async function loadFolders() {
  try { folders.value = (await subjectAPI.folders())?.folders || [] } catch { folders.value = [] }
}

async function doImport(it) {
  if (!props.dramaId) return
  importingId.value = it.id
  try {
    await subjectAPI.importTo(props.dramaId, it.assetType, it.id)
    emit('imported', it)
  } catch { /* 后端提示已覆盖 */ } finally {
    importingId.value = 0
  }
}

async function doSaveAsSubject(it) {
  savingId.value = it.id
  try { await subjectAPI.saveAsSubject(it.assetType, it.id) } catch { /* 保持静默 */ } finally {
    savingId.value = 0
  }
}

async function doDelete(it) {
  try { await subjectAPI.del(it.assetType, it.id); load() } catch { /* ignore */ }
}
async function doRestore(it) {
  try { await subjectAPI.restore(it.assetType, it.id); load() } catch { /* ignore */ }
}
async function doPurge(it) {
  try { await subjectAPI.purge(it.assetType, it.id); load() } catch { /* ignore */ }
}

function openDetail(it) {
  if (it.layer !== 'project') detail.value = it
}

onMounted(() => { load(); loadFolders() })
</script>

<style scoped>
.al-card { border: 1px solid var(--border); border-radius: var(--radius); background: var(--bg-1); padding: 12px; margin-bottom: 12px; }
.al-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.al-tabs { display: flex; gap: 2px; background: var(--bg-2); border-radius: 6px; padding: 2px; }
.al-tab { border: 0; background: transparent; color: var(--text-1); font-size: 12px; padding: 4px 12px; border-radius: 5px; cursor: pointer; }
.al-tab--on { background: var(--bg-0); color: var(--text-0); font-weight: 600; box-shadow: 0 1px 3px rgb(0 0 0 / 12%); }
.al-subtitle { font-size: 11px; color: var(--text-2); }
.al-trash-tip { margin-top: 8px; font-size: 11px; color: var(--warning, #b45309); background: var(--warning-bg, rgb(180 83 9 / 8%)); border-radius: 6px; padding: 5px 10px; }
.al-filters { display: flex; gap: 8px; margin-top: 10px; flex-wrap: wrap; }
.al-search { flex: 1; min-width: 220px; }
.al-select { width: 130px; }
.al-loading, .al-empty { padding: 26px 10px; text-align: center; font-size: 12px; color: var(--text-2); display: flex; align-items: center; justify-content: center; gap: 6px; }
.al-empty { display: block; }
.al-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 10px; margin-top: 12px; }
.al-item { border: 1px solid var(--border); border-radius: 8px; background: var(--bg-0); overflow: hidden; display: flex; flex-direction: column; }
.al-thumb { position: relative; aspect-ratio: 3 / 4; background: var(--bg-2); cursor: pointer; }
.al-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.al-thumb-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: var(--text-3); font-size: 12px; }
.al-layer { position: absolute; top: 6px; left: 6px; font-size: 10px; padding: 1px 7px; border-radius: 999px; background: rgb(0 0 0 / 55%); color: #fff; }
.al-item--official .al-layer { background: var(--accent); }
.al-meta { padding: 7px 9px 2px; display: flex; flex-direction: column; gap: 2px; }
.al-name { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.al-dims { font-size: 10px; color: var(--text-2); }
.al-actions { padding: 6px 9px 9px; display: flex; gap: 6px; flex-wrap: wrap; margin-top: auto; }
.al-pager { display: flex; align-items: center; justify-content: center; gap: 12px; margin-top: 12px; font-size: 11px; }
</style>
