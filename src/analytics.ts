import { createAnalytics } from '@akiplaylab/web-common/analytics'

const { hostname, pathname, protocol, port } = window.location
const analytics = createAnalytics({
  enabled: import.meta.env.PROD && import.meta.env.MODE === 'production' &&
    protocol === 'https:' && !port && hostname === 'akiplaylab.github.io' &&
    (pathname === '/mahjong5/' || pathname === '/mahjong5/index.html'),
  measurementId: import.meta.env.VITE_GA_MEASUREMENT_ID,
})

const initialized = analytics.initialize()

export function trackRound(event: 'round_start' | 'round_end') {
  if (navigator.onLine === false) return
  void initialized.then(ready => {
    if (ready) analytics.track(event)
  })
}
