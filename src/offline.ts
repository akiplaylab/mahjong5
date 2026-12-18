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
  let preparing = false
  let preparationTimer: number | undefined
  const observed = new WeakSet<EventTarget>()
  let probed: ServiceWorker | undefined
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
    if (state !== 'preparing') {
      clearTimeout(preparationTimer)
      preparationTimer = undefined
    }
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

  // Bound API calls independently of installation (which runs in the worker).
  async function bounded<T>(operation: Promise<T>): Promise<T> {
    let timer: number | undefined
    try {
      return await Promise.race([
        operation,
        new Promise<never>((_, reject) => {
          timer = window.setTimeout(() => reject(new Error('Service Worker request timed out')), 10000)
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }

  function observe(target: EventTarget | null | undefined, event: string) {
    if (!target || observed.has(target)) return
    observed.add(target)
    target.addEventListener(event, inspect)
  }

  function inspect() {
    const next = workers.controller
    if (controller && next && next !== controller) reload = true
    controller = next

    observe(registration, 'updatefound')
    observe(registration?.installing, 'statechange')
    observe(registration?.waiting, 'statechange')
    observe(registration?.active, 'statechange')

    if (preparation !== 'ready') {
      // An activated worker has completed the verified-cache installation.
      // A controlling worker from another scope (e.g. a parent preview)
      // cannot establish readiness for this app.
      const controlling = next?.scriptURL === scriptURL ? next : undefined
      const active = registration?.active
      if (active?.state === 'activated' || controlling?.state === 'activated') {
        show('ready')
      } else {
        const worker = active ?? controlling
        if (worker && worker !== probed) {
          probed = worker
          // Some clients may not observe the final worker state transition.
          // Ask the active worker for proof of its verified, active cache.
          void request(worker, 'check-offline').then(verified => {
            if (verified && (registration?.active === worker || workers.controller === worker)) show('ready')
          })
        } else if (!preparing && registration && !worker && !registration.installing && !registration.waiting) {
          show('failed')
        }
      }
    }

    reloadHome()
    void apply()
  }

  workers.addEventListener('controllerchange', inspect)

  async function check() {
    if (!registration || !checkDue || !safe() || checking) return
    checkDue = false
    if (!navigator.onLine || registration.installing) return
    checking = true
    try {
      await bounded(registration.update())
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
    probed = undefined
    if (preparation !== 'ready') {
      show('preparing')
      clearTimeout(preparationTimer)
      // Installation itself may take longer than a registration API call.
      preparationTimer = window.setTimeout(() => {
        inspect()
        if (preparation === 'preparing') show('failed')
      }, 45000)
    }
    // A controlling worker can establish readiness before lookup completes.
    inspect()
    try {
      const found = await bounded(workers.getRegistration(scope))
      if (found?.scope === scope) registration = found
      if (!registration || (!registration.active && !registration.installing && !registration.waiting)) {
        if (!navigator.onLine) throw new Error('Offline worker is unavailable')
        checkDue = false
        const registered = await bounded(workers.register(base + 'service-worker.js', { scope: base, updateViaCache: 'none' }))
        if (registered.scope !== scope) throw new Error('Unexpected worker scope')
        registration = registered
      }
    } catch {
      if (preparation !== 'ready') show('failed')
    } finally {
      preparing = false
      inspect()
      void check()
    }
  }

  // ready is an independent notification path if getRegistration or a
  // statechange notification is delayed. It can resolve for an ancestor scope.
  void workers.ready.then(current => {
    if (current.scope !== scope) return
    registration = current
    inspect()
    void check()
  })

  function resume() {
    inspect()
    if (!preparing && (preparation === 'failed' || (!registration && navigator.onLine))) void prepare()
    void check()
  }

  retry.addEventListener('click', prepare)
  window.addEventListener('online', () => {
    if (preparation === 'failed' || !registration) void prepare()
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
