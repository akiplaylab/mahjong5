export function prepareOffline(canUpdate: () => boolean) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return

  const status = document.querySelector('#offline-status')!
  const readyIcon = document.querySelector('#offline-ready-icon')!
  const retry = document.querySelector<HTMLButtonElement>('#offline-retry')!
  const updateStatus = document.querySelector<HTMLElement>('#offline-update')!
  const table = document.querySelector<HTMLElement>('main')!
  document.querySelector<HTMLElement>('#offline')!.hidden = false
  const workers = navigator.serviceWorker
  const base = import.meta.env.BASE_URL
  const scope = new URL(base, location.href).href
  let registration: ServiceWorkerRegistration | undefined
  let preparing = false
  let checking = false
  let checkDue = true
  let applying = false
  let controller = workers.controller
  let reload = false
  let reloading = false

  const messages = {
    preparing: 'オフラインで遊ぶ準備中…',
    ready: 'オフラインでも遊べます',
    failed: 'オフラインの準備に失敗しました',
  }

  function show(state: keyof typeof messages) {
    readyIcon.toggleAttribute('hidden', state !== 'ready')
    status.textContent = messages[state]
    retry.hidden = state !== 'failed'
  }

  function safe() {
    return document.visibilityState === 'visible' && canUpdate()
  }

  function lock(locked: boolean) {
    table.inert = locked
    updateStatus.textContent = locked ? '更新しています…' : ''
  }

  function reloadHome() {
    if (!reload || !safe() || reloading) return
    reloading = true
    lock(true)
    const recover = () => {
      reloading = false
      lock(false)
    }
    const timer = window.setTimeout(recover, 6000)
    try {
      location.reload()
    } catch {
      clearTimeout(timer)
      recover()
    }
  }

  function request(worker: ServiceWorker, type: string) {
    return new Promise<boolean>(resolve => {
      const { port1, port2 } = new MessageChannel()
      const finish = (accepted: boolean) => {
        clearTimeout(timer)
        port1.close()
        resolve(accepted)
      }
      const timer = window.setTimeout(() => finish(false), 5000)
      port1.onmessage = event => finish(event.data === true)
      try {
        worker.postMessage({ type, deadline: Date.now() + 5000 }, [port2])
      } catch {
        finish(false)
      }
    })
  }

  async function apply() {
    const waiting = registration?.waiting
    if (!waiting || !registration?.active || applying || !safe() || reload) return
    applying = true
    try {
      if (!await request(waiting, 'check-update') || !safe() || registration.waiting !== waiting) return

      const focused = document.activeElement
      const controlled = Boolean(workers.controller)
      lock(true)

      await new Promise<void>(resolve => {
        const finish = () => {
          clearTimeout(timer)
          waiting.removeEventListener('statechange', changed)
          workers.removeEventListener('controllerchange', changed)
          resolve()
        }
        const changed = () => {
          if (waiting.state === 'redundant' ||
              (waiting.state === 'activated' && (!controlled || workers.controller === waiting))) finish()
        }
        const timer = window.setTimeout(finish, 6000)
        waiting.addEventListener('statechange', changed)
        workers.addEventListener('controllerchange', changed)
        void request(waiting, 'apply-update').then(accepted => {
          if (!accepted) finish()
        })
      })

      if (waiting.state === 'activated' && (!controlled || workers.controller === waiting)) reload = true
      reloadHome()
      if (!reloading) {
        lock(false)
        if (focused instanceof HTMLElement) focused.focus({ preventScroll: true })
      }
    } finally {
      applying = false
    }
  }

  function inspect() {
    reloadHome()
    void apply()
  }

  workers.addEventListener('controllerchange', () => {
    const next = workers.controller
    if (controller && next && next !== controller) {
      reload = true
      reloadHome()
    }
    controller = next
  })

  function observe(worker: ServiceWorker) {
    worker.addEventListener('statechange', inspect)
  }

  async function check() {
    if (!registration || !checkDue || !safe() || checking) return
    checkDue = false
    if (!navigator.onLine || registration.installing) return
    checking = true
    try {
      await registration.update()
    } catch {
    } finally {
      checking = false
      inspect()
      if (checkDue) void check()
    }
  }

  async function prepare() {
    if (preparing) return
    preparing = true
    show('preparing')
    try {
      registration = await workers.getRegistration(scope)
      if (registration?.scope !== scope) registration = undefined
      if (!registration || (!registration.active && !registration.installing && !registration.waiting)) {
        if (!navigator.onLine) throw new Error('Offline worker is unavailable')
        registration = await workers.register(base + 'service-worker.js', { scope: base, updateViaCache: 'none' })
        checkDue = false
      }
      const current = registration
      current.addEventListener('updatefound', () => {
        if (current.installing) observe(current.installing)
      })
      if (current.installing) observe(current.installing)
      const worker = current.active ?? current.installing ?? current.waiting
      if (!worker) throw new Error('Offline worker is unavailable')
      await new Promise<void>((resolve, reject) => {
        const checkState = () => {
          if (worker.state === 'activated') {
            worker.removeEventListener('statechange', checkState)
            resolve()
          } else if (worker.state === 'redundant') {
            worker.removeEventListener('statechange', checkState)
            reject(new Error('Offline installation failed'))
          }
        }
        worker.addEventListener('statechange', checkState)
        checkState()
      })
      show('ready')
      inspect()
      void check()
    } catch {
      show(workers.controller?.scriptURL === new URL(base + 'service-worker.js', location.href).href ? 'ready' : 'failed')
    } finally {
      preparing = false
    }
  }

  function resume() {
    inspect()
    void check()
  }

  retry.addEventListener('click', prepare)
  window.addEventListener('online', () => {
    if (!retry.hidden) void prepare()
  })
  document.addEventListener('visibilitychange', resume)
  void prepare()

  return {
    enterHome() {
      checkDue = true
      resume()
    },
    resume,
  }
}
