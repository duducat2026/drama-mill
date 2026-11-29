<!--
  Drama Mill — 镜头参数标签选择器（U6）：六组枚举下拉 + 反向提示词 + 智能扩写开关 + 扩写产物回显
  AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
-->
<template>
  <div class="shot-tag-picker">
    <div class="shot-tag-groups">
      <label v-for="g in SHOT_TAG_GROUPS" :key="g.key" class="shot-tag-field">
        <span class="shot-tag-label">{{ g.label }}</span>
        <select
          class="input shot-tag-select"
          :value="currentOf(g)"
          @change="setTag(g, ($event.target as HTMLSelectElement).value)"
        >
          <option value="">未选</option>
          <option v-for="v in shotTagChoices(g, currentOf(g))" :key="v" :value="v">{{ v }}</option>
        </select>
      </label>
    </div>
    <div class="shot-tag-negative">
      <span class="shot-tag-label">反向提示词</span>
      <input
        class="input"
        type="text"
        :value="sb?.negative_prompt || sb?.negativePrompt || ''"
        placeholder="不想出现的元素：文字、水印、多余路人…"
        @blur="setRaw('negative_prompt', ($event.target as HTMLInputElement).value)"
      />
    </div>
    <div class="shot-tag-foot">
      <label class="shot-tag-switch" title="发送前先用文本模型扩写一次画面描述（结果可编辑，仅生成一次不重跑）">
        <input
          type="checkbox"
          :checked="!!Number(sb?.prompt_extend ?? sb?.promptExtend ?? 0)"
          @change="setRaw('prompt_extend', ($event.target as HTMLInputElement).checked ? 1 : 0)"
        />
        <span>镜头描述自动扩写</span>
      </label>
      <span class="shot-tag-hint">所选标签将在生成视频时拼入提示词（未选不注入）</span>
    </div>
    <label v-if="extended" class="field shot-tag-extended">
      <span class="field-label">扩写产物 <span class="dim">(发送时优先使用；可编辑)</span></span>
      <textarea
        :value="extended"
        class="textarea"
        rows="4"
        @blur="setRaw('extended_prompt', ($event.target as HTMLTextAreaElement).value)"
      />
    </label>
  </div>
</template>

<script setup lang="ts">
import { SHOT_TAG_GROUPS, shotTagChoices } from '~/utils/shot-tags'

// 运行时 props 声明（SFC 宏编译器无法解析 `| null` 联合类型）
const props = defineProps({
  sb: { type: Object, default: null },
  updateField: { type: Function, required: true },
})

/** 组键 camelCase → 行数据优先 snake 再 camel（列表接口两种形态都出现过） */
function rawKey(key: string): string {
  return key.replace(/[A-Z]/g, (ch) => `_${ch.toLowerCase()}`)
}

function currentOf(g: { key: string }): string {
  const sb = props.sb as Record<string, any> | null
  if (!sb) return ''
  return sb[g.key] || sb[rawKey(g.key)] || ''
}

function setTag(g: { key: string; column: string }, value: string) {
  if (props.sb) props.updateField(props.sb, g.column, value)
}

function setRaw(field: string, value: any) {
  if (props.sb) props.updateField(props.sb, field, value)
}

const extended = computed(() => props.sb?.extended_prompt || props.sb?.extendedPrompt || '')
</script>

<style scoped>
.shot-tag-picker {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--border, rgba(255, 255, 255, 0.08));
  border-radius: 10px;
  background: var(--bg-raised, rgba(255, 255, 255, 0.02));
}
.shot-tag-groups {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.shot-tag-field {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.shot-tag-label {
  font-size: 11px;
  color: var(--text-dim, #888);
}
.shot-tag-select {
  font-size: 12px;
  padding: 4px 6px;
}
.shot-tag-negative {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.shot-tag-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.shot-tag-switch {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  cursor: pointer;
}
.shot-tag-hint {
  font-size: 11px;
  color: var(--text-dim, #888);
}
.shot-tag-extended {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
@media (max-width: 900px) {
  .shot-tag-groups {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
