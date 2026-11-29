<!--
  Drama Mill — 角色配音绑定行（U3）：从音色库三来源（官方预设 / AI 生成 / 用户上传）中选音色绑定到角色
  AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
-->
<template>
  <div class="voice-binding-row">
    <select v-model="selectedKey" class="voice-binding-select" :disabled="busy" @change="onPick">
      <option value="">（未绑定，配音时将失败）</option>
      <optgroup label="官方预设">
        <option v-for="v in presetVoices" :key="v.key" :value="v.key">{{ v.name }}</option>
      </optgroup>
      <optgroup label="我的音色">
        <option v-for="v in myVoices" :key="v.key" :value="v.key">{{ v.name }}（{{ kindLabel(v.kind) }}）</option>
      </optgroup>
    </select>
    <button class="btn btn-sm btn-ghost" :disabled="!currentSample" title="试听当前音色" @click.stop="preview(currentSample)">
      <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" stroke="none"><polygon points="6 3 20 12 6 21 6 3"/></svg>
    </button>
    <button v-if="selectedKey && selectedKey !== boundKey" class="btn btn-sm" :disabled="busy" @click.stop="bind(selectedKey)">
      {{ busy ? '绑定中' : '绑定' }}
    </button>
    <button v-if="boundKey" class="btn btn-sm btn-ghost" :disabled="busy" title="解除绑定" @click.stop="bind(null)">解绑</button>
    <span v-if="boundKey" class="voice-binding-current dim">{{ boundName }}</span>
    <button class="btn btn-sm btn-ghost" title="新增音色：上传样音 / AI 生成" @click.stop="creating = !creating">＋音色</button>
  </div>
  <!-- 三来源入口：官方预设（列表内置）/ 用户上传 / AI 生成 -->
  <div v-if="creating" class="voice-binding-create">
    <label class="voice-create-upload">
      <input type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac" hidden @change="onFilePicked" />
      {{ pickedFile ? pickedFile.name : '选择样音文件（3~12 秒）' }}
    </label>
    <input v-model="newName" type="text" placeholder="音色名称（可选）" class="voice-create-input" />
    <button class="btn btn-sm" :disabled="!pickedFile || busy" @click.stop="uploadVoice">{{ busy ? '处理中…' : '上传登记' }}</button>
    <span class="voice-create-or dim">或</span>
    <input v-model="aiBrief" type="text" placeholder="音色描述，如：低沉磁性男声" class="voice-create-input" />
    <button class="btn btn-sm" :disabled="!aiBrief.trim() || busy" @click.stop="generateVoice">AI 生成</button>
  </div>
</template>

<script setup>
import { toast } from 'vue-sonner'
import { voiceAPI } from '~/composables/useApi'

const props = defineProps({
  character: { type: Object, required: true },
})
const emit = defineEmits(['bound'])

const busy = ref(false)
const voices = ref({ preset: [], mine: [] })
const selectedKey = ref('')
const creating = ref(false)
const pickedFile = ref(null)
const newName = ref('')
const aiBrief = ref('')

// 音色目录共享一次请求（多角色行复用），失败静默保留空列表
let voicesCache = null
async function loadVoices() {
  if (!voicesCache) voicesCache = voiceAPI.list().catch(() => ({ preset: [], mine: [] }))
  voices.value = await voicesCache
}
onMounted(loadVoices)

/** 新增音色后刷新目录并失效共享缓存，自动选中新音色 */
function adoptVoice(v) {
  voices.value = { ...voices.value, mine: [...voices.value.mine, v] }
  voicesCache = Promise.resolve(voices.value)
  selectedKey.value = v.key
}

const presetVoices = computed(() => voices.value.preset || [])
const myVoices = computed(() => voices.value.mine || [])
const allVoices = computed(() => [...presetVoices.value, ...myVoices.value])

const boundKey = computed(() => props.character.voice_id || props.character.voiceId || '')
const boundVoice = computed(() => allVoices.value.find((v) => v.key === boundKey.value) || null)
const boundName = computed(() => boundVoice.value?.name || boundKey.value)
const currentSample = computed(() =>
  (allVoices.value.find((v) => v.key === selectedKey.value) || boundVoice.value)?.samplePath || '')

function kindLabel(kind) {
  return kind === 'ai' ? 'AI 生成' : kind === 'upload' ? '用户上传' : kind
}
function onPick() { /* 选择后由「绑定」按钮显式提交，避免误触 */ }

async function bind(key) {
  busy.value = true
  try {
    await voiceAPI.bind(props.character.id, key)
    props.character.voice_id = key
    props.character.voiceId = key
    toast.success(key ? '配音音色已绑定' : '已解除音色绑定')
    emit('bound', { characterId: props.character.id, voiceKey: key })
  } catch (e) {
    toast.error(e.message || '绑定失败')
  } finally {
    busy.value = false
  }
}

let audioEl = null
function preview(samplePath) {
  if (!samplePath) return
  if (audioEl) { audioEl.pause(); audioEl = null }
  audioEl = new Audio('/' + samplePath)
  audioEl.play().catch(() => toast.error('样音试听失败，文件可能已清理'))
}

function onFilePicked(e) {
  pickedFile.value = e.target.files?.[0] || null
}

async function uploadVoice() {
  if (!pickedFile.value || busy.value) return
  busy.value = true
  try {
    adoptVoice(await voiceAPI.upload(pickedFile.value, newName.value.trim() || undefined))
    toast.success('样音已登记，点「绑定」生效')
    pickedFile.value = null
    newName.value = ''
  } catch (e) {
    toast.error(e.message || '上传失败')
  } finally {
    busy.value = false
  }
}

async function generateVoice() {
  if (!aiBrief.value.trim() || busy.value) return
  busy.value = true
  try {
    adoptVoice(await voiceAPI.generateAi({
      name: newName.value.trim() || undefined,
      brief: aiBrief.value.trim(),
      character_id: props.character?.id,
    }))
    toast.success('AI 音色已生成，点「绑定」生效')
    aiBrief.value = ''
  } catch (e) {
    toast.error(e.message || 'AI 生成失败')
  } finally {
    busy.value = false
  }
}
</script>

<style scoped>
.voice-binding-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
}
.voice-binding-select {
  flex: 1;
  min-width: 0;
  background: var(--bg-input, #141414);
  color: var(--text, #eee);
  border: 1px solid var(--border, #333);
  border-radius: 6px;
  padding: 3px 6px;
  font-size: 11px;
}
.voice-binding-current {
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 110px;
}
.voice-binding-create {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  padding: 4px 0 2px 18px;
  font-size: 11px;
}
.voice-create-upload {
  cursor: pointer;
  color: var(--text-dim, #999);
  border: 1px dashed var(--border, #444);
  border-radius: 6px;
  padding: 3px 8px;
}
.voice-create-input {
  width: 150px;
  background: var(--bg-input, #141414);
  color: var(--text, #eee);
  border: 1px solid var(--border, #333);
  border-radius: 6px;
  padding: 3px 6px;
  font-size: 11px;
}
.voice-create-or { padding: 0 2px; }
</style>
