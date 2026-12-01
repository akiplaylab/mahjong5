const cachePrefix = `mahjong5-offline:${self.registration.scope}:`
const cacheName = cachePrefix + revision
const index = build.base + 'index.html'
const assets = new Map(build.assets.map(([path, hash]) => [build.base + path, hash]))

async function install() {
  const cache = await caches.open(cacheName)
  const results = await Promise.allSettled(Array.from(assets, async ([path, expected]) => {
    const response = await fetch(path, { cache: 'no-store', redirect: 'error' })
    if (!response.ok) throw new Error(`Unable to download ${path}`)
    const body = await response.clone().arrayBuffer()
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', body))
    const hash = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
    if (hash !== expected) throw new Error(`Unexpected version of ${path}`)
    await cache.put(path, response)
  }))
  if (results.some(result => result.status === 'rejected')) {
    await caches.delete(cacheName)
    throw new Error('Offline files are incomplete')
  }
}

self.addEventListener('install', event => event.waitUntil(install()))

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName)
      .map(key => caches.delete(key)))
  })())
})

async function serve(request, path) {
  return await caches.match(path, { cacheName }) ?? fetch(request)
}

self.addEventListener('fetch', event => {
  const { request } = event
  const { origin, pathname } = new URL(request.url)
  if (request.method !== 'GET' || origin !== self.location.origin) return
  if (request.mode === 'navigate' && (pathname === build.base || pathname === index)) {
    event.respondWith(serve(request, index))
  } else if (assets.has(pathname)) {
    event.respondWith(serve(request, pathname))
  }
})
