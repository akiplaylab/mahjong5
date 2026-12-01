export function prepareOffline() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return

  const status = document.querySelector('#offline-status')!
  const readyIcon = document.querySelector('#offline-ready-icon')!
  const retry = document.querySelector<HTMLButtonElement>('#offline-retry')!
  document.querySelector<HTMLElement>('#offline')!.hidden = false
  const workers = navigator.serviceWorker
  const base = import.meta.env.BASE_URL
  let pending = false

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

  async function prepare() {
    if (pending) return
    pending = true
    show('preparing')
    try {
      const registration = await workers.register(base + 'service-worker.js', { scope: base, updateViaCache: 'none' })
      const worker = registration.active ?? registration.installing ?? registration.waiting
      if (!worker) throw new Error('Offline worker is unavailable')
      await new Promise<void>((resolve, reject) => {
        const check = () => {
          if (worker.state === 'activated') {
            worker.removeEventListener('statechange', check)
            resolve()
          } else if (worker.state === 'redundant') {
            worker.removeEventListener('statechange', check)
            reject(new Error('Offline installation failed'))
          }
        }
        worker.addEventListener('statechange', check)
        check()
      })
      show('ready')
    } catch {
      if (workers.controller?.scriptURL === new URL(base + 'service-worker.js', location.href).href) {
        show('ready')
      } else {
        show('failed')
      }
    } finally {
      pending = false
    }
  }

  retry.addEventListener('click', prepare)
  window.addEventListener('online', () => {
    if (!retry.hidden) void prepare()
  })
  void prepare()
}
