import { read, save } from './storage'

const { hostname, pathname, protocol, port } = window.location
const measurementId = import.meta.env.VITE_GA_MEASUREMENT_ID?.trim() ?? ''
const canMeasure = import.meta.env.PROD && import.meta.env.MODE === 'production' &&
  protocol === 'https:' && !port && hostname === 'akiplaylab.github.io' &&
  (pathname === '/mahjong5/' || pathname === '/mahjong5/index.html') &&
  /^G-[A-Z0-9]+$/.test(measurementId)

const disableKey = `ga-disable-${measurementId}`
const browser: Window & {
  dataLayer?: IArguments[]
  gtag?: (...args: unknown[]) => void
} = window

let enabled = read('analytics') !== 'off'
let tagLoaded: Promise<boolean> | undefined
let configured = false
let generation = 0

function loadTag() {
  const dataLayer = browser.dataLayer ??= []
  browser.gtag ??= function () { dataLayer.push(arguments) }
  browser.gtag('js', new Date())

  return new Promise<boolean>(resolve => {
    const script = document.createElement('script')
    const finish = (loaded: boolean) => {
      window.clearTimeout(timeout)
      script.onload = null
      script.onerror = null
      if (!loaded) script.remove()
      resolve(loaded)
    }
    const timeout = window.setTimeout(() => finish(false), 5000)
    script.async = true
    script.src = `https://www.googletagmanager.com/gtag/js?id=${measurementId}`
    script.onload = () => finish(true)
    script.onerror = () => finish(false)
    try { document.head.appendChild(script) } catch { finish(false) }
  })
}

function isActive() {
  return enabled && navigator.onLine
}

async function updateAnalytics() {
  if (!canMeasure) return
  Reflect.set(browser, disableKey, !isActive())
  if (!isActive() || configured) return

  tagLoaded ??= loadTag()
  if (!await tagLoaded || !isActive() || configured) return
  browser.gtag?.('config', measurementId, {
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    send_page_view: false,
  })
  configured = true
  browser.gtag?.('event', 'page_view', { send_to: measurementId })
}

window.addEventListener('offline', () => {
  generation++
  void updateAnalytics()
})
window.addEventListener('online', updateAnalytics)
void updateAnalytics()

export function isAnalyticsEnabled() {
  return enabled
}

export function setAnalyticsEnabled(value: boolean) {
  enabled = value
  if (!enabled) generation++
  void updateAnalytics()
  save('analytics', enabled ? 'on' : 'off')
}

export async function trackRound(event: 'round_start' | 'round_end') {
  if (!tagLoaded || !isActive()) return
  const eventGeneration = generation
  if (!configured) await tagLoaded
  if (configured && isActive() && eventGeneration === generation) {
    browser.gtag?.('event', event, { send_to: measurementId })
  }
}
