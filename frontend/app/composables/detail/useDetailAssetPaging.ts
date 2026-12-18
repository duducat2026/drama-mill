/*
 * Drama Mill — 项目详情「素材库」按类分页数据层（自 useDetailAssets 拆出）
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 *
 * 素材不再随 summary 全量下发：首次进入素材库 tab 才并行拉三类第 1 页（每页 24），
 * 「全部」tab 三个分区各自独立翻页；编辑/上传/生图回写只刷新对应类型当前页。
 */
import { toast } from 'vue-sonner'
import type { Ref } from 'vue'
import { dramaAPI } from '~/composables/useApi'

export const ASSET_PAGE_SIZE = 24
const KIND_LABEL: Record<string, string> = { character: '角色', scene: '场景', prop: '道具' }
const KIND_ORDER: Record<string, number> = { character: 0, scene: 1, prop: 2 }

export function useDetailAssetPaging(dramaId: number, drama: Ref<any>, assetTab: Ref<string>) {
  const assetsLoaded = ref(false)
  const assetLoading = ref(false)
  const assetsByType = reactive<Record<string, { items: any[]; page: number; total: number; total_pages: number }>>({
    character: { items: [], page: 1, total: 0, total_pages: 0 },
    scene: { items: [], page: 1, total: 0, total_pages: 0 },
    prop: { items: [], page: 1, total: 0, total_pages: 0 },
  })

  // 响应为 snake_case；补 kindKey/kind 与 finalPrompt 别名，卡片/弹窗绑定与拆分前一致
  function normalizeItems(type: string, rows: any[]) {
    return rows.map(r => ({ ...r, kindKey: type, kind: KIND_LABEL[type], finalPrompt: r.final_prompt ?? r.finalPrompt ?? '' }))
  }

  async function loadAssetType(type: string, page = assetsByType[type].page) {
    const res = await dramaAPI.assets(dramaId, type as 'character' | 'scene' | 'prop', { page, page_size: ASSET_PAGE_SIZE })
    const st = assetsByType[type]
    st.items = normalizeItems(type, res.items || [])
    st.page = res.pagination.page
    st.total = res.pagination.total
    st.total_pages = res.pagination.total_pages
  }

  // tab 懒加载入口：首次进入素材库才发请求；force 用于变更后整体重拉
  async function ensureAssetsLoaded(force = false) {
    if (assetsLoaded.value && !force) return
    assetLoading.value = true
    try {
      await Promise.all([loadAssetType('character', 1), loadAssetType('scene', 1), loadAssetType('prop', 1)])
      assetsLoaded.value = true
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      assetLoading.value = false
    }
  }

  function gotoAssetPage(type: string, p: number) {
    const st = assetsByType[type]
    if (p < 1 || p > st.total_pages) return
    loadAssetType(type, p).catch((e: any) => toast.error(e.message))
  }

  // 当前页素材扁平列表（空态判断/单类筛选用）；排序口径与拆分前一致
  const materials = computed(() => {
    const list: any[] = []
    for (const type of ['character', 'scene', 'prop']) list.push(...assetsByType[type].items)
    return list.sort((a, b) => (KIND_ORDER[a.kindKey] - KIND_ORDER[b.kindKey]) || (a.id - b.id))
  })
  const visibleAssets = computed(() =>
    assetTab.value === 'all' ? materials.value : materials.value.filter(m => m.kindKey === assetTab.value),
  )
  // 徽标计数：已加载用分页 total，未加载用 summary counts（不触发素材请求）
  const assetTotal = computed(() => {
    if (assetsLoaded.value) return assetsByType.character.total + assetsByType.scene.total + assetsByType.prop.total
    const c = drama.value?.counts
    return c ? (c.characters || 0) + (c.scenes || 0) + (c.props || 0) : 0
  })
  // 按类型分组：全部模式下三个分区各自带分页状态；筛选单类时只保留该类
  const assetGroups = computed(() => {
    const groups = ['character', 'scene', 'prop'].map(type => ({
      kindKey: type,
      label: KIND_LABEL[type],
      items: assetsByType[type].items,
      page: assetsByType[type].page,
      total: assetsByType[type].total,
      total_pages: assetsByType[type].total_pages,
    }))
    return assetTab.value === 'all' ? groups : groups.filter(g => g.kindKey === assetTab.value)
  })

  return {
    ASSET_PAGE_SIZE,
    assetsByType,
    assetsLoaded,
    assetLoading,
    loadAssetType,
    ensureAssetsLoaded,
    gotoAssetPage,
    materials,
    visibleAssets,
    assetTotal,
    assetGroups,
  }
}