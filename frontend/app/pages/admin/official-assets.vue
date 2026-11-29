<!--
  Drama Mill — admin 官方主体管理（U2：user_id IS NULL + origin='official' 强制）
  AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
-->
<template>
  <div>
    <div class="admin-page-title">官方主体</div>
    <div class="admin-page-desc">平台精选角色 / 场景 / 道具（种子随 docker/initdb 初始化，official_key 幂等不覆盖编辑）。官方行不属于任何用户与项目，用户「引入本项目」仅建引用，不复制形象文件。</div>

    <div class="admin-toolbar">
      <input v-model="q" class="input" placeholder="回车搜索名称" @keyup.enter="load(1)" />
      <select v-model="type" class="input" @change="load(1)">
        <option value="all">全部类型</option>
        <option value="character">角色</option>
        <option value="scene">场景</option>
        <option value="prop">道具</option>
      </select>
      <button class="btn btn-sm" @click="load(1)">查询</button>
      <button class="btn btn-sm btn-primary" @click="openCreate">新增官方主体</button>
    </div>

    <div class="admin-table-wrap">
      <table class="admin-table">
        <thead>
          <tr>
            <th>形象</th><th>名称</th><th>类型</th><th>official_key</th><th>创建时间</th><th>操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="`${r.asset_type}-${r.id}`">
            <td><img v-if="imgOf(r)" :src="imgOf(r)" class="oa-thumb" alt="" /><span v-else class="dim">—</span></td>
            <td><strong>{{ r.name }}</strong></td>
            <td><span class="admin-tag admin-tag-gray">{{ TYPE_LABELS[r.asset_type] || r.asset_type }}</span></td>
            <td style="font-family:monospace;font-size:11.5px">{{ r.official_key || '-' }}</td>
            <td>{{ (r.created_at || '').slice(0, 10) || '-' }}</td>
            <td>
              <button class="btn btn-sm" @click="openEdit(r)">编辑</button>
              <button class="btn btn-sm btn-danger" style="margin-left:6px" @click="remove(r)">下架</button>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="!rows.length && !loading" class="admin-empty">暂无官方主体（可执行种子导入或手动新增）</div>
    </div>

    <div class="admin-pager">
      <span>共 {{ total }} 条 · 第 {{ page }} / {{ totalPages }} 页</span>
      <button class="btn btn-sm" :disabled="page <= 1" @click="load(page - 1)">上一页</button>
      <button class="btn btn-sm" :disabled="page >= totalPages" @click="load(page + 1)">下一页</button>
    </div>

    <!-- 新增 / 编辑弹窗 -->
    <div v-if="dlg.open" class="oa-mask" @click.self="dlg.open = false">
      <div class="oa-dialog">
        <div class="oa-title">{{ dlg.id ? '编辑官方主体' : '新增官方主体' }}</div>
        <label class="oa-field"><span>类型</span>
          <select v-model="dlg.asset_type" class="input" :disabled="!!dlg.id">
            <option value="character">角色</option><option value="scene">场景</option><option value="prop">道具</option>
          </select>
        </label>
        <label class="oa-field"><span>名称 *</span><input v-model="dlg.name" class="input" maxlength="120" placeholder="如：李清照" /></label>
        <label v-if="!dlg.id" class="oa-field"><span>official_key</span><input v-model="dlg.official_key" class="input" maxlength="64" placeholder="留空自动生成（幂等锚点）" /></label>
        <label class="oa-field"><span>描述</span><textarea v-model="dlg.description" class="input" rows="2" maxlength="500"></textarea></label>
        <label class="oa-field"><span>形象提示词</span><textarea v-model="dlg.prompt" class="input" rows="3" maxlength="2000"></textarea></label>
        <label class="oa-field"><span>形象图路径</span><input v-model="dlg.imageUrl" class="input" placeholder="static/images/... （可空，后台生成后回填）" /></label>
        <div class="oa-foot">
          <button class="btn" @click="dlg.open = false">取消</button>
          <button class="btn btn-primary" :disabled="!dlg.name.trim() || dlg.saving" @click="save">{{ dlg.saving ? '保存中…' : '保存' }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { toast } from 'vue-sonner'
import { officialAPI } from '~/composables/useApi'
definePageMeta({ layout: 'admin' })

const TYPE_LABELS: Record<string, string> = { character: '角色', scene: '场景', prop: '道具' }

const rows = ref<any[]>([])
const total = ref(0)
const page = ref(1)
const pageSize = 20
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))
const q = ref('')
const type = ref('all')
const loading = ref(false)

const dlg = reactive({
  open: false, saving: false, id: 0, asset_type: 'character',
  name: '', official_key: '', description: '', prompt: '', imageUrl: '',
})

function imgOf(r: any) {
  const raw = r.image_url || ''
  if (!raw) return ''
  return raw.startsWith('/') ? raw : `/${raw}`
}

async function load(p = page.value) {
  loading.value = true
  page.value = p
  try {
    const res = await officialAPI.list({ type: type.value, q: q.value, page: p, pageSize })
    rows.value = res?.items || []
    total.value = res?.total || 0
  } catch (e: any) {
    toast.error(e.message || '加载失败')
  } finally {
    loading.value = false
  }
}

function openCreate() {
  Object.assign(dlg, { open: true, saving: false, id: 0, asset_type: 'character', name: '', official_key: '', description: '', prompt: '', imageUrl: '' })
}

function openEdit(r: any) {
  // 列表字段直接回填（描述/提示词留空则不更新，PUT 只改提交的字符串字段）
  Object.assign(dlg, {
    open: true, saving: false, id: r.id, asset_type: r.asset_type,
    name: r.name || '', official_key: r.official_key || '', description: '', prompt: '', imageUrl: r.image_url || '',
  })
}

async function save() {
  dlg.saving = true
  try {
    const body: Record<string, any> = { name: dlg.name.trim() }
    // 空串不提交：后端 PUT 逐字覆盖字符串字段，留空 = 保持原值
    if (dlg.description.trim()) body.description = dlg.description.trim()
    if (dlg.prompt.trim()) body.prompt = dlg.prompt.trim()
    if (dlg.imageUrl.trim()) body.imageUrl = dlg.imageUrl.trim()
    if (dlg.id) {
      await officialAPI.update(dlg.asset_type, dlg.id, body)
      toast.success('官方主体已更新')
    } else {
      if (dlg.official_key.trim()) body.official_key = dlg.official_key.trim()
      await officialAPI.create(dlg.asset_type, body)
      toast.success('官方主体已创建')
    }
    dlg.open = false
    await load(1)
  } catch (e: any) {
    toast.error(e.message || '保存失败')
  } finally {
    dlg.saving = false
  }
}

async function remove(r: any) {
  try {
    await officialAPI.del(r.asset_type, r.id)
    toast.success('已下架（软删，引用行保留）')
    await load()
  } catch (e: any) {
    toast.error(e.message || '下架失败')
  }
}

onMounted(() => load(1))
</script>

<style scoped>
.oa-thumb { width: 40px; height: 52px; object-fit: cover; border-radius: 4px; display: block; background: var(--bg-2); }
.oa-mask { position: fixed; inset: 0; z-index: 90; background: rgb(0 0 0 / 45%); display: flex; align-items: center; justify-content: center; }
.oa-dialog { width: min(520px, 92vw); max-height: 86vh; overflow-y: auto; background: var(--bg-1); border: 1px solid var(--border); border-radius: 10px; padding: 18px 20px; }
.oa-title { font-size: 14px; font-weight: 700; margin-bottom: 14px; }
.oa-field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 12px; font-size: 12px; }
.oa-field span { color: var(--text-1); }
.oa-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
</style>
