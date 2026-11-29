/*
 * Drama Mill — AI 短剧自动化生产平台 (https://github.com/duducat2026/drama-mill)
 * Copyright (C) 2026 Drama Mill <52859273@qq.com>
 * AGPL-3.0-or-later. See <https://www.gnu.org/licenses/>.
 */

/** 全站共享的当前工作室状态；切换/创建后整页刷新，清空旧工作室查询缓存。 */
import { workspaceAPI, type Workspace, type WorkspaceSession } from '~/api/workspace'

export function useWorkspace() {
  const { isLoggedIn, user, replaceToken } = useAuth()
  const workspaces = useState<Workspace[]>('workspace_items', () => [])
  const currentWorkspace = useState<Workspace | null>('workspace_current', () => null)
  const enabled = useState<boolean>('workspace_enabled', () => false)
  const loaded = useState<boolean>('workspace_loaded', () => false)
  const loadedUserId = useState<number | null>('workspace_loaded_user_id', () => null)

  async function refresh(force = false) {
    if (loaded.value && !force && loadedUserId.value === user.value?.id) return currentWorkspace.value
    if (!isLoggedIn.value) return null
    const data = await workspaceAPI.list()
    workspaces.value = data.items || []
    enabled.value = data.enabled === true
    currentWorkspace.value = data.items.find(item => item.id === data.current_workspace_id) || null
    loaded.value = true
    loadedUserId.value = user.value?.id ?? null
    return currentWorkspace.value
  }

  function applySession(data: WorkspaceSession) {
    replaceToken(data.token)
    if (data.workspaces) workspaces.value = data.workspaces
    if (data.workspace) {
      workspaces.value = [...workspaces.value.filter(item => item.id !== data.workspace.id), data.workspace]
      currentWorkspace.value = data.workspace
    }
    loaded.value = true
    loadedUserId.value = user.value?.id ?? null
  }

  function reloadWorkspace() {
    if (typeof window !== 'undefined') window.location.reload()
  }

  async function createWorkspace(name: string) {
    const data = await workspaceAPI.create(name.trim())
    applySession(data)
    reloadWorkspace()
  }

  async function switchWorkspace(workspaceId: number) {
    if (currentWorkspace.value?.id === workspaceId) return
    const data = await workspaceAPI.switch(workspaceId)
    applySession(data)
    reloadWorkspace()
  }

  async function updateWorkspace(data: Parameters<typeof workspaceAPI.update>[0]) {
    await workspaceAPI.update(data)
    await refresh(true)
  }

  return {
    workspaces, currentWorkspace, enabled, loaded,
    refresh, applySession, reloadWorkspace, createWorkspace, switchWorkspace, updateWorkspace,
  }
}
