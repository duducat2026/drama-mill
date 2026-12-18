/*
 * Drama Mill — episode 工作台逻辑模块（分镜生成时长与模型单次生成能力对齐）
 * AGPL-3.0 licensed. (C) 2026 Drama Mill <52859273@qq.com>
 */

/**
 * 模型时长能力镜像表：与后端 adapters/video-duration.ts 同值（修改必须双侧同步）。
 * 单个分镜头的生成时长与所选模型单次生成能力保持一致：分镜时长透传，超区间收敛到边界。
 */
export function videoDurationRange(model) {
  const name = String(model || '').trim()
  const i = name.lastIndexOf('/')
  const bare = i >= 0 ? name.slice(i + 1) : name
  if (bare.startsWith('happywan')) return { min: 2, max: 45 }
  if (bare.startsWith('wan3.0')) return { min: 2, max: 30 }
  if (bare.startsWith('happyhorse')) return { min: 3, max: 15 }
  // wan2.7 / wan2.6 旧格式与未知模型兜底
  return { min: 2, max: 15 }
}

export function useVideoDurationRange(wb: any) {
  const videoModel = wb.videoModel
  const videoConfigs = wb.videoConfigs
  const lockedVideoConfigId = wb.lockedVideoConfigId
  const videoDuration = wb.videoDuration
  const bareModelName = (...args: any[]) => wb.bareModelName(...args)
  const configModels = (...args: any[]) => wb.configModels(...args)

  // 生效模型：显式选择 → 集锁定配置首模型 → 最高优先级启用配置首模型（与后端 getActiveConfig 选路一致）
  const effectiveVideoModel = computed(() => {
    const picked = bareModelName(videoModel.value)
    if (picked) return picked
    const cfgs = [...(videoConfigs.value || [])].filter(c => c.is_active).sort((a, b) => (b.priority || 0) - (a.priority || 0))
    const locked = lockedVideoConfigId.value ? cfgs.find(c => c.id === lockedVideoConfigId.value) : null
    return configModels(locked || cfgs[0])[0] || ''
  })
  const range = computed(() => videoDurationRange(effectiveVideoModel.value))
  // 切换分镜/切换模型/手动输入后时长超出当前模型单次生成区间即收敛到边界
  watch([range, videoDuration], ([r, value]) => {
    const num = Number(value)
    if (!Number.isFinite(num)) return
    const clamped = Math.min(r.max, Math.max(r.min, num))
    if (clamped !== num) videoDuration.value = clamped
  }, { immediate: true })

  return { effectiveVideoModel, videoDurationRange: range }
}