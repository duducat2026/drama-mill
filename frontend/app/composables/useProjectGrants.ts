/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** 项目三能力授权草稿；owner/admin 的隐式权限不在授权表重复展示。 */
import { projectGrantAPI, workspaceMemberAPI, type ProjectGrant, type WorkspaceMember } from '~/api/workspace'
import type { Ref } from 'vue'

export interface GrantDraft {
  enabled: boolean
  can_edit: boolean
  can_manage: boolean
}

export function useProjectGrants(dramaId: Ref<number | null>, open: Ref<boolean>) {
  const grants = ref<ProjectGrant[]>([])
  const members = ref<WorkspaceMember[]>([])
  const drafts = ref<Record<number, GrantDraft>>({})
  const loading = ref(false)
  const error = ref('')
  const eligibleMembers = computed(() => members.value.filter(member => member.status === 'active' && member.role === 'member'))
  const implicitManagers = computed(() => members.value.filter(member => member.status === 'active' && member.role !== 'member'))

  function syncDrafts() {
    const byUser = new Map(grants.value.filter(grant => !grant.revoked_at).map(grant => [grant.user_id, grant]))
    drafts.value = Object.fromEntries(eligibleMembers.value.map(member => {
      const grant = byUser.get(member.user_id)
      return [member.user_id, {
        enabled: !!grant?.can_view,
        can_edit: grant?.can_edit === true,
        can_manage: grant?.can_manage === true,
      }]
    }))
  }

  async function load() {
    const id = dramaId.value
    if (!open.value || !id) return
    loading.value = true
    error.value = ''
    try {
      const [grantData, memberData] = await Promise.all([projectGrantAPI.list(id), workspaceMemberAPI.list()])
      grants.value = grantData.items || []
      members.value = memberData.items || []
      syncDrafts()
    } catch (err: any) {
      error.value = err?.message || '项目授权加载失败'
    } finally {
      loading.value = false
    }
  }

  async function save(userId: number) {
    const id = dramaId.value
    const draft = drafts.value[userId]
    if (!id || !draft) return
    const existing = grants.value.some(grant => grant.user_id === userId && !grant.revoked_at)
    if (!draft.enabled) {
      if (existing) await projectGrantAPI.revoke(id, userId)
    } else {
      await projectGrantAPI.set(id, userId, {
        can_view: true,
        can_edit: draft.can_edit,
        can_manage: draft.can_manage,
      })
    }
    await load()
  }

  watch([open, dramaId], () => { if (open.value && dramaId.value) load() }, { immediate: true })

  return { grants, members, drafts, loading, error, eligibleMembers, implicitManagers, load, save }
}
