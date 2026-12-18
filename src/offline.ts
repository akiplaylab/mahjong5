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
  const scriptURL = new URL(base + 'service-worker.js', location.href).href
  let registration: ServiceWorkerRegistration | undefined
  let preparationTimer: number | undefined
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

  let preparation: keyof typeof messages = 'preparing'

  function show(state: keyof typeof messages) {
    preparation = state
    if (state !== 'preparing') clearTimeout(preparationTimer)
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
    const next = workers.controller
    if (controller && next && next !== controller) reload = true
    controller = next

    registration?.addEventListener('updatefound', inspect)
    for (const worker of [registration?.installing, registration?.waiting, registration?.active]) {
      worker?.addEventListener('statechange', inspect)
    }

    if (preparation !== 'ready') {
      // Initial installation must finish activation. After navigation, the
      // matching controller also identifies the worker if its state is stale.
      if (registration?.active?.state === 'activated' || next?.scriptURL === scriptURL) {
        void hasOfflineCache().then(available => {
          if (available && preparation !== 'ready') show('ready')
        }).catch(() => {})
      } else if (!checking && registration && !registration.active && !registration.installing && !registration.waiting) {
        show('failed')
      }
    }

    reloadHome()
    void apply()
  }

  workers.addEventListener('controllerchange', inspect)

  function bounded<T>(operation: Promise<T>): Promise<T> {
    let timer: number
    return Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(reject, 10000)
      }),
    ]).finally(() => clearTimeout(timer))
  }

  async function hasOfflineCache() {
    // Use the existing installation and activation markers from the same
    // scoped cache, without depending on an additional worker message.
    for (const cacheName of await caches.keys()) {
      if (!cacheName.startsWith(`mahjong5-offline:${scope}:`)) continue
      const markers = await Promise.all(['verified', 'active'].map(key =>
        caches.match(new URL(`?offline-cache=${key}`, scope).href, { cacheName })))
      if (markers.every(Boolean)) return true
    }
    return false
  }

  async function check() {
    const needsPreparation = preparation === 'failed' || (!registration && (navigator.onLine || preparation !== 'ready'))
    if (checking || (!needsPreparation && (!registration || !checkDue || !safe()))) return
    checking = true
    try {
      if (needsPreparation) await prepare()
      if (!registration || !checkDue || !safe()) return
      checkDue = false
      if (!navigator.onLine || registration.installing) return
      await bounded(registration.update())
    } catch {
    } finally {
      checking = false
      inspect()
      if (registration && checkDue && safe()) void check()
    }
  }

  async function prepare() {
    if (preparation !== 'ready') {
      show('preparing')
      clearTimeout(preparationTimer)
      preparationTimer = window.setTimeout(() => {
        show('failed')
        inspect()
      }, 45000)
    }
    inspect()
    try {
      const found = await bounded(Promise.race([workers.getRegistration(scope), scopedReady]))
      if (found?.scope === scope) registration = found
      if (!registration || (!registration.active && !registration.installing && !registration.waiting)) {
        if (!navigator.onLine) throw new Error('Offline worker is unavailable')
        checkDue = false
        registration = await bounded(workers.register(base + 'service-worker.js', { scope: base, updateViaCache: 'none' }))
      }
    } catch {
      if (preparation !== 'ready') show('failed')
      checkDue = false
    }
    inspect()
  }

  // ready can resolve for a parent scope. Only this app's registration is usable.
  const scopedReady = workers.ready.then(current => {
    if (current.scope !== scope) return new Promise<never>(() => {})
    registration = current
    inspect()
    return current
  })

  function resume() {
    inspect()
    void check()
  }

  retry.addEventListener('click', check)
  window.addEventListener('online', () => {
    if (preparation === 'failed' || !registration) void check()
  })
  document.addEventListener('visibilitychange', resume)
  void check()

  return {
    enterHome() {
      checkDue = true
      resume()
    },
    resume,
  }
}
