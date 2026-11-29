/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** 当前团队成员与邀请；member 只能读成员列表，邀请操作由后端再次校验。 */
import { workspaceInviteAPI, workspaceMemberAPI, type WorkspaceInvite, type WorkspaceMember, type WorkspaceRole } from '~/api/workspace'

export function useWorkspaceMembers() {
  const { currentWorkspace } = useWorkspace()
  const members = ref<WorkspaceMember[]>([])
  const invites = ref<WorkspaceInvite[]>([])
  const loading = ref(false)
  const error = ref('')
  const canManage = computed(() => currentWorkspace.value?.type === 'team'
    && (currentWorkspace.value.role === 'owner' || currentWorkspace.value.role === 'admin'))

  async function refresh() {
    if (!currentWorkspace.value || currentWorkspace.value.type !== 'team') {
      members.value = []
      invites.value = []
      return
    }
    loading.value = true
    error.value = ''
    try {
      const [memberData, inviteData] = await Promise.all([
        workspaceMemberAPI.list(),
        canManage.value ? workspaceInviteAPI.list() : Promise.resolve({ items: [] }),
      ])
      members.value = memberData.items || []
      invites.value = inviteData.items || []
    } catch (err: any) {
      error.value = err?.message || '成员加载失败'
      throw err
    } finally {
      loading.value = false
    }
  }

  async function updateRole(userId: number, role: WorkspaceRole) {
    await workspaceMemberAPI.updateRole(userId, role)
    await refresh()
  }

  async function removeMember(userId: number) {
    await workspaceMemberAPI.remove(userId)
    await refresh()
  }

  async function createInvite(input: { email?: string; username?: string; role: WorkspaceRole }) {
    const invite = await workspaceInviteAPI.create(input)
    await refresh()
    return invite
  }

  async function revokeInvite(id: number) {
    await workspaceInviteAPI.revoke(id)
    await refresh()
  }

  return {
    members, invites, loading, error, canManage, refresh,
    updateRole, removeMember, createInvite, revokeInvite,
  }
}
