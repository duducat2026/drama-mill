export function useOverseasTaskPolling(tick: () => Promise<boolean>, delay = 2500) {
  let timer: ReturnType<typeof setTimeout> | null = null
  let visibilityHandler: (() => void) | null = null
  let stopped = false

  function clearTimer() {
    if (timer) clearTimeout(timer)
    timer = null
  }

  function clearVisibility() {
    if (visibilityHandler) document.removeEventListener('visibilitychange', visibilityHandler)
    visibilityHandler = null
  }

  function stop() {
    stopped = true
    clearTimer()
    clearVisibility()
  }

  function schedule() {
    clearTimer()
    clearVisibility()
    if (stopped) return
    if (typeof document !== 'undefined' && document.hidden) {
      visibilityHandler = () => {
        visibilityHandler = null
        if (!document.hidden) schedule()
      }
      document.addEventListener('visibilitychange', visibilityHandler, { once: true })
      return
    }
    timer = setTimeout(async () => {
      timer = null
      let active = false
      try { active = await tick() } catch { active = true }
      if (active && !stopped) schedule()
    }, delay)
  }

  function start() {
    stopped = false
    schedule()
  }

  onBeforeUnmount(stop)
  return { start, stop }
}
