export function prepareOffline() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return

  const status = document.querySelector('#offline-status')!
  const retry = document.querySelector<HTMLButtonElement>('#offline-retry')!
  document.querySelector<HTMLElement>('#offline')!.hidden = false
  const workers = navigator.serviceWorker
  const base = import.meta.env.BASE_URL
  let pending = false

  function show(message: string, failed = false) {
    status.textContent = message
    retry.hidden = !failed
  }

  async function prepare() {
    if (pending) return
    pending = true
    show('オフラインで遊ぶ準備中…')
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
      show('オフラインで遊べます')
    } catch {
      if (workers.controller?.scriptURL === new URL(base + 'service-worker.js', location.href).href) {
        show('オフラインで遊べます')
      } else {
        show('オフラインの準備に失敗しました', true)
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
