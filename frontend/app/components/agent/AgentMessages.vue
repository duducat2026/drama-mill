<!--
  Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
  Copyright (C) 2026 Drama Mill <52859273@qq.com>

  This program is free software: you can redistribute it and/or modify
  it under the terms of the GNU Affero General Public License as published by
  the Free Software Foundation, either version 3 of the License, or
  (at your option) any later version.

  This program is distributed in the hope that it will be useful,
  but WITHOUT ANY WARRANTY; without even the implied warranty of
  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
  GNU Affero General Public License for more details.

  You should have received a copy of the GNU Affero General Public License
  along with this program.  If not, see <https://www.gnu.org/licenses/>.
-->

<script setup lang="ts">
/**
 * U1 消息流：user/assistant/system 气泡 + 工具轨迹 chip + 创作计划卡。
 * 计划卡「确认执行」是费用产生的唯一按钮（FD-07）；执行后组件内轮询批次进度。
 * 注意 props 纪律：messages 传 reactive 数组本体，子组件内对象字段变更可回传渲染。
 */
import { Bot, User, Info, Loader2, PlayCircle, CheckCircle2 } from 'lucide-vue-next'
import { api } from '~/composables/useApi'

const props = defineProps<{
  messages: any[]
  sending: boolean
  sessionId: number
}>()

const executing = ref(0)
const execError = ref('')
const batchState = ref<Record<number, any>>({})
const emit = defineEmits<{ executed: [] }>()

function planRows(m: any): Array<[string, string]> {
  const p = m.plan || {}
  const novel = p.novel?.upload_path ? `附件 ${String(p.novel.upload_path).split('/').pop()}`
    : p.novel?.existing_id ? `文档库小说 #${p.novel.existing_id}` : '—'
  return [
    ['项目名称', p.title || '—'],
    ['来源', novel],
    ['目标集数', `${p.episodes_target ?? '—'} 集`],
    ['风格 / 画幅', `${p.style || '—'} · ${p.aspect_ratio || '—'}`],
    ['生产链路', (p.pipeline || []).join(' → ') || '—'],
    ['预估成本', typeof p.estimated_cost === 'number' ? `¥${p.estimated_cost.toFixed(2)}` : '以入账为准'],
  ]
}

async function onExecute(m: any) {
  if (executing.value) return
  executing.value = m.id
  execError.value = ''
  try {
    const res: any = await api.post(`/agent-chat/sessions/${props.sessionId}/execute`, {
      message_id: m.id, plan_hash: m.plan_hash, confirmed: true,
    })
    m.drama_id = res.drama_id
    m.executed = res
    pollBatch(res.batch_id)
    emit('executed')
  } catch (err: any) {
    execError.value = err?.message || '执行失败'
  } finally {
    executing.value = 0
  }
}

/** 批次进度轻轮询：30s 一次，完成/失败即停 */
async function pollBatch(batchId: number) {
  for (let i = 0; i < 40; i++) {
    try {
      const detail: any = await api.get(`/production-batch/${batchId}`)
      batchState.value[batchId] = detail
      if (['completed', 'done', 'failed', 'cancelled'].includes(detail?.status)) return
    } catch { return }
    await new Promise(r => setTimeout(r, 30000))
  }
}

function batchLabel(m: any) {
  const id = m.executed?.batch_id
  const st = id ? batchState.value[id] : null
  if (m.executed?.replayed) return `批次 #${id} 已在生产中`
  return st?.status ? `批次 #${id} · ${st.status}` : `批次 #${id} 已启动`
}
</script>

<template>
  <div class="agent-messages">
    <div v-for="(m, i) in messages" :key="m.id || `tmp-${i}`" class="msg-row" :class="`msg-${m.role}`">
      <div class="msg-avatar">
        <Bot v-if="m.role === 'assistant'" :size="15" />
        <User v-else-if="m.role === 'user'" :size="15" />
        <Info v-else :size="14" />
      </div>
      <div class="msg-body">
        <div v-if="m.tools?.length" class="tool-chips">
          <span v-for="(t, ti) in m.tools" :key="ti" class="tag">{{ t }}</span>
        </div>
        <p v-if="m.content" class="msg-text" :class="{ system: m.role === 'system' }">{{ m.content }}</p>
        <span v-if="m.streaming" class="stream-cursor"><Loader2 :size="13" class="spin" /> 生成中…</span>
        <p v-if="m.error" class="msg-error">{{ m.error }}</p>

        <!-- 创作计划卡 -->
        <div v-if="m.plan" class="plan-card card">
          <div class="plan-head">
            <b>创作计划</b>
            <span class="tag tag-accent">{{ m.plan.action }}</span>
          </div>
          <table class="plan-table">
            <tr v-for="[k, v] in planRows(m)" :key="k">
              <td>{{ k }}</td><td>{{ v }}</td>
            </tr>
          </table>
          <div v-if="!m.drama_id" class="plan-actions">
            <button class="btn btn-primary btn-sm" :disabled="!!executing" @click="onExecute(m)">
              <PlayCircle :size="14" /> 确认执行
            </button>
            <span class="plan-tip">执行后将创建项目并启动生产，产生模型费用</span>
          </div>
          <div v-else class="plan-done">
            <CheckCircle2 :size="14" /> {{ batchLabel(m) }}
            <NuxtLink v-if="m.drama_id" :to="`/drama/${m.drama_id}`" class="plan-link">查看项目</NuxtLink>
          </div>
          <p v-if="execError" class="msg-error">{{ execError }}</p>
        </div>
      </div>
    </div>

    <div v-if="!messages.length && !sending" class="empty-state">
      <p class="empty-title">说出你的创作意图</p>
      <p class="empty-desc">例如：把文档库里的《宋词三百首》做成 20 集竖屏短剧</p>
    </div>
  </div>
</template>

<style scoped>
.agent-messages { display: flex; flex-direction: column; gap: 14px; }
.msg-row { display: flex; gap: 10px; }
.msg-user { flex-direction: row-reverse; }
.msg-avatar {
  width: 30px; height: 30px; border-radius: 50%; flex: none;
  display: flex; align-items: center; justify-content: center;
  background: var(--bg-secondary, rgba(128, 128, 128, 0.12)); color: var(--text-secondary, #888);
}
.msg-user .msg-avatar { background: var(--accent-soft, rgba(79, 195, 247, 0.15)); color: var(--accent, #4fc3f7); }
.msg-body { max-width: 78%; display: flex; flex-direction: column; gap: 6px; }
.msg-user .msg-body { align-items: flex-end; }
.msg-text {
  margin: 0; padding: 10px 14px; border-radius: 12px; white-space: pre-wrap; word-break: break-word;
  background: var(--bg-secondary, rgba(128, 128, 128, 0.08)); line-height: 1.65;
}
.msg-user .msg-text { background: var(--accent-soft, rgba(79, 195, 247, 0.14)); }
.msg-text.system { background: transparent; color: var(--text-secondary, #999); font-size: 13px; padding: 2px 0; }
.tool-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.stream-cursor { display: inline-flex; align-items: center; gap: 4px; color: var(--text-secondary, #999); font-size: 12px; }
.msg-error { margin: 0; color: var(--danger, #ef5350); font-size: 13px; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.plan-card { padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; min-width: 320px; }
.plan-head { display: flex; align-items: center; gap: 8px; }
.plan-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.plan-table td { padding: 3px 6px; vertical-align: top; }
.plan-table td:first-child { color: var(--text-secondary, #999); width: 88px; white-space: nowrap; }
.plan-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.plan-tip { font-size: 12px; color: var(--text-secondary, #999); }
.plan-done { display: flex; align-items: center; gap: 8px; color: var(--success, #66bb6a); font-size: 13px; }
.plan-link { color: var(--accent, #4fc3f7); font-size: 13px; }
</style>
