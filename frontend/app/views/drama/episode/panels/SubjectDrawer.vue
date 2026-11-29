<!--
  Drama Mill — U2 主体详情抽屉（主视图 / 三视图四格 / 造型 / 小传 / 版本）
  AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
-->
<template>
  <div class="sd-overlay" @click.self="$emit('close')">
    <aside class="sd-drawer">
      <header class="sd-head">
        <div>
          <strong class="sd-name">{{ item.name }}</strong>
          <span class="tag">{{ typeLabel }}</span>
          <span class="tag mono">{{ item.layer === 'official' ? '官方主体' : '我的主体' }}</span>
        </div>
        <button class="btn btn-sm btn-ghost" @click="$emit('close')"><X :size="13" /></button>
      </header>
      <div class="sd-flow">角色五件套：名称 → 主视图 → 三视图 → 造型 → 小传（音色即将上线）</div>

      <section class="sd-sec">
        <div class="sd-sec-title">主视图</div>
        <div class="sd-main-img">
          <img v-if="mainImg" :src="mainImg" :alt="item.name" />
          <div v-else class="sd-placeholder">暂无主视图</div>
        </div>
      </section>

      <section class="sd-sec">
        <div class="sd-sec-title">三视图</div>
        <div class="sd-frames">
          <div v-for="f in FRAMES" :key="f.key" class="sd-frame">
            <img v-if="frameOf(f.key)" :src="frameOf(f.key)" :alt="f.label" />
            <div v-else class="sd-placeholder">{{ f.label }}</div>
            <span class="sd-frame-label">{{ f.label }}</span>
          </div>
        </div>
      </section>

      <section class="sd-sec">
        <div class="sd-sec-title">造型 <span class="dim">({{ styles.length }})</span></div>
        <div v-for="s in styles" :key="s.id" class="sd-style">
          <img v-if="styleImg(s)" :src="styleImg(s)" class="sd-style-img" alt="" />
          <div v-else class="sd-style-img sd-placeholder">无图</div>
          <div class="sd-style-meta">
            <strong>{{ s.name }}</strong>
            <span class="dim sd-style-prompt" :title="s.prompt || ''">{{ s.prompt || '未填造型提示词' }}</span>
          </div>
          <button class="btn btn-sm" title="设为当前造型" @click="applyStyle(s)">设为当前</button>
          <button class="btn btn-sm btn-ghost" title="删除造型" @click="removeStyle(s)"><X :size="11" /></button>
        </div>
        <div class="sd-style-add">
          <input v-model="newStyle.name" class="sd-input" type="text" placeholder="造型名称，如：夜行劲装" maxlength="60" />
          <input v-model="newStyle.prompt" class="sd-input" type="text" placeholder="造型提示词（可选）" maxlength="500" />
          <button class="btn btn-sm btn-primary" :disabled="!newStyle.name.trim() || addingStyle" @click="addStyle">
            <Loader2 v-if="addingStyle" :size="11" class="animate-spin" />
            新增造型
          </button>
        </div>
      </section>

      <section v-if="item.assetType === 'character'" class="sd-sec">
        <div class="sd-sec-title">小传</div>
        <textarea v-model="biography" class="sd-bio" rows="4" placeholder="写点角色的来龙去脉，帮助提示词 Agent 保持人设"></textarea>
        <button class="btn btn-sm" :disabled="!biography.trim() || savingBio" @click="saveBio">{{ savingBio ? '保存中…' : '保存小传' }}</button>
      </section>

      <section class="sd-sec">
        <div class="sd-sec-title">音色</div>
        <button class="btn btn-sm" disabled title="即将上线">音色即将上线</button>
      </section>

      <section class="sd-sec">
        <div class="sd-sec-title">版本历史 <span class="dim">({{ versions.length }})</span></div>
        <div v-if="!versions.length" class="dim sd-none">该主体还没有生成记录</div>
        <div v-for="v in versions" :key="v.task_id" class="sd-version">
          <img v-if="versionImg(v)" :src="versionImg(v)" class="sd-version-img" alt="" />
          <div class="sd-version-meta">
            <span class="mono">{{ v.created_at || '' }}</span>
            <span class="dim">{{ v.frame_type ? FRAME_LABELS[v.frame_type] || v.frame_type : '主视图' }}{{ v.model ? ` · ${v.model}` : '' }}</span>
          </div>
          <button class="btn btn-sm" @click="applyVersion(v)">设为当前</button>
        </div>
      </section>
    </aside>
  </div>
</template>

<script setup>
import { subjectAPI } from '~/composables/useApi'
import { Loader2, X } from 'lucide-vue-next'

const props = defineProps({ item: { type: Object, required: true } })
const emit = defineEmits(['close'])

const FRAMES = [
  { key: 'front', label: '正' },
  { key: 'side', label: '侧' },
  { key: 'back', label: '背' },
  { key: 'closeup', label: '特写' },
]
const FRAME_LABELS = { front: '正面', side: '侧面', back: '背面', closeup: '特写' }
const TYPE_LABELS = { character: '角色', scene: '场景', prop: '道具' }

const styles = ref([])
const versions = ref([])
const biography = ref(props.item.biography || '')
const newStyle = reactive({ name: '', prompt: '' })
const addingStyle = ref(false)
const savingBio = ref(false)

const typeLabel = computed(() => TYPE_LABELS[props.item.assetType] || props.item.assetType)

function urlOf(raw) {
  if (!raw) return ''
  return raw.startsWith('/') ? raw : `/${raw.replace(/^\/+/, '')}`
}
const mainImg = computed(() => urlOf(props.item.imageUrl) || urlOf(props.item.localPath))
function styleImg(s) { return urlOf(s.imageUrl) || urlOf(s.localPath) }
function versionImg(v) { return urlOf(v.image_url) || urlOf(v.local_path) }
function frameOf(key) {
  const hit = versions.value.find((v) => v.frame_type === key && versionImg(v))
  return hit ? versionImg(hit) : ''
}

async function loadAll() {
  const t = props.item.assetType
  try { styles.value = await subjectAPI.styles(t, props.item.id) || [] } catch { styles.value = [] }
  try { versions.value = await subjectAPI.versions(t, props.item.id) || [] } catch { versions.value = [] }
}

async function addStyle() {
  addingStyle.value = true
  try {
    await subjectAPI.addStyle(props.item.assetType, props.item.id, { name: newStyle.name.trim(), prompt: newStyle.prompt.trim() })
    newStyle.name = ''
    newStyle.prompt = ''
    await loadAll()
  } catch { /* 后端信息已在控制台 */ } finally {
    addingStyle.value = false
  }
}

async function applyStyle(s) {
  try { await subjectAPI.applyStyle(props.item.assetType, props.item.id, s.id); await loadAll() } catch { /* ignore */ }
}

async function removeStyle(s) {
  try { await subjectAPI.delStyle(props.item.assetType, props.item.id, s.id); await loadAll() } catch { /* ignore */ }
}

async function applyVersion(v) {
  try { await subjectAPI.applyVersion(props.item.assetType, props.item.id, v.task_id); await loadAll() } catch { /* ignore */ }
}

async function saveBio() {
  savingBio.value = true
  try { await subjectAPI.update('character', props.item.id, { biography: biography.value }) } catch { /* ignore */ } finally {
    savingBio.value = false
  }
}

onMounted(loadAll)
</script>

<style scoped>
.sd-overlay { position: fixed; inset: 0; z-index: 80; background: rgb(0 0 0 / 45%); display: flex; justify-content: flex-end; }
.sd-drawer { width: min(460px, 94vw); height: 100%; overflow-y: auto; background: var(--bg-1); border-left: 1px solid var(--border); padding: 14px 16px 28px; }
.sd-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.sd-name { font-size: 15px; }
.sd-flow { margin-top: 8px; font-size: 10px; color: var(--text-2); background: var(--bg-2); border-radius: 6px; padding: 5px 9px; }
.sd-sec { margin-top: 16px; }
.sd-sec-title { font-size: 12px; font-weight: 600; margin-bottom: 8px; }
.sd-main-img { border: 1px solid var(--border); border-radius: 8px; overflow: hidden; aspect-ratio: 3 / 4; max-height: 280px; background: var(--bg-2); }
.sd-main-img img { width: 100%; height: 100%; object-fit: contain; display: block; }
.sd-frames { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.sd-frame { position: relative; border: 1px solid var(--border); border-radius: 6px; overflow: hidden; aspect-ratio: 1; background: var(--bg-2); }
.sd-frame img { width: 100%; height: 100%; object-fit: cover; display: block; }
.sd-frame-label { position: absolute; bottom: 2px; left: 4px; font-size: 9px; color: #fff; background: rgb(0 0 0 / 55%); border-radius: 4px; padding: 0 4px; }
.sd-placeholder { display: flex; align-items: center; justify-content: center; height: 100%; color: var(--text-3); font-size: 10px; }
.sd-style, .sd-version { display: flex; align-items: center; gap: 8px; border: 1px solid var(--border); border-radius: 6px; padding: 6px 8px; margin-bottom: 6px; }
.sd-style-img, .sd-version-img { width: 40px; height: 40px; object-fit: cover; border-radius: 4px; background: var(--bg-2); flex: none; }
.sd-style-meta, .sd-version-meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; font-size: 11px; }
.sd-style-prompt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10px; }
.sd-style-add { display: flex; flex-direction: column; gap: 6px; margin-top: 8px; }
.sd-input { font-size: 12px; }
.sd-bio { width: 100%; font-size: 12px; resize: vertical; margin-bottom: 6px; }
.sd-none { font-size: 11px; }
</style>
