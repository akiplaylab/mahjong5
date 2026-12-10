import { createAnalytics } from '@akiplaylab/web-common/analytics'
import { read } from './storage'

export const analyticsSettingKey = 'analytics'

export function readAnalyticsEnabled() {
  return read(analyticsSettingKey) !== 'off'
}

const { hostname, pathname, protocol, port } = window.location
const isPublicDeployment = import.meta.env.PROD && import.meta.env.MODE === 'production' &&
  protocol === 'https:' && !port && hostname === 'akiplaylab.github.io' &&
  (pathname === '/mahjong5/' || pathname === '/mahjong5/index.html')

const analytics = createAnalytics({
  measurementId: import.meta.env.VITE_GA_MEASUREMENT_ID,
  enabled: isPublicDeployment && readAnalyticsEnabled(),
})

void analytics.initialize()
window.addEventListener('online', () => void analytics.initialize())

export function setAnalyticsEnabled(enabled: boolean) {
  analytics.setEnabled(isPublicDeployment && enabled)
}

export function trackRound(event: 'round_start' | 'round_end') {
  analytics.track(event)
}
