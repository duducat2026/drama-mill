import { ref, watch, type Ref } from 'vue'
import { playgroundAPI } from '~/api/playground'
import type { OpenJob } from '~/api/openApi'
import { useOverseasTaskPolling } from './episode/useOverseasTaskPolling'

const ACTIVE = new Set(['queued', 'running'])

export function useCanvasJobPolling(jobs: Ref<Record<string, OpenJob>>) {
  let active = false

  async function poll() {
    const pending = Object.values(jobs.value).filter(job => ACTIVE.has(job.status))
    if (!pending.length) return false
    await Promise.allSettled(pending.map(async job => {
      const next = await playgroundAPI.get(job.job_id)
      jobs.value[next.job_id] = next
    }))
    return Object.values(jobs.value).some(job => ACTIVE.has(job.status))
  }

  const polling = useOverseasTaskPolling(poll, 2500)

  function sync() {
    const next = Object.values(jobs.value).some(job => ACTIVE.has(job.status))
    if (next && !active) polling.start()
    if (!next && active) polling.stop()
    active = next
  }

  watch(jobs, sync, { deep: true, immediate: true })
  return { poll, sync }
}
