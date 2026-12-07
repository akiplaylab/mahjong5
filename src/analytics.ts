import { createAnalytics } from '@akiplaylab/web-common/analytics'

const { hostname, pathname, protocol, port } = window.location
const analytics = createAnalytics({
  enabled: import.meta.env.PROD && import.meta.env.MODE === 'production' &&
    protocol === 'https:' && !port && hostname === 'akiplaylab.github.io' &&
    (pathname === '/mahjong5/' || pathname === '/mahjong5/index.html'),
  measurementId: import.meta.env.VITE_GA_MEASUREMENT_ID,
})

let initialization: Promise<boolean> | undefined
let connectionGeneration = 0

function initialize() {
  if (initialization || !navigator.onLine) return
  initialization = analytics.initialize().then(ready => {
    if (!ready && !navigator.onLine) initialization = undefined
    return ready
  })
}

window.addEventListener('offline', () => { connectionGeneration++ })
window.addEventListener('online', initialize)
initialize()

export function trackRound(event: 'round_start' | 'round_end') {
  if (!navigator.onLine) return
  const generation = connectionGeneration
  void initialization?.then(ready => {
    if (ready && generation === connectionGeneration) analytics.track(event)
  })
}
