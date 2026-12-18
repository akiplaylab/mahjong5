const cachePrefix = `mahjong5-offline:${self.registration.scope}:`
const cacheName = cachePrefix + revision
const index = build.base + 'index.html'
const assets = new Map(build.assets.map(([path, hash]) => [build.base + path, hash]))
const cacheKey = key => new URL(`?offline-cache=${key}`, self.registration.scope).href
const retained = cacheKey('retain-previous')
const verified = cacheKey('verified')
const active = cacheKey('active')
let activationRequested = false

async function install() {
  const cache = await caches.open(cacheName)
  if (await cache.match(verified)) return
  const results = await Promise.allSettled(Array.from(assets, async ([path, expected]) => {
    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(), 30000)
    let response, body
    try {
      response = await fetch(path, { cache: 'no-store', redirect: 'error', signal: timeout.signal })
      if (!response.ok) throw new Error(`Unable to download ${path}`)
      body = await response.clone().arrayBuffer()
    } finally {
      clearTimeout(timer)
    }
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', body))
    const hash = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
    if (hash !== expected) throw new Error(`Unexpected version of ${path}`)
    await cache.put(path, response)
  }))
  if (results.some(result => result.status === 'rejected')) {
    await caches.delete(cacheName)
    throw new Error('Offline files are incomplete')
  }
  await cache.put(verified, new Response())
}

self.addEventListener('install', event => event.waitUntil(install()))

function inScope(client) {
  const { pathname } = new URL(client.url)
  return client.url.startsWith(self.registration.scope) && (pathname === build.base || pathname === index)
}

async function appClients() {
  return (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(inScope)
}

async function soleClient(source) {
  const clients = await appClients()
  return clients.length === 1 && clients[0].id === source.id && clients[0].visibilityState === 'visible'
}

self.addEventListener('message', event => {
  const type = event.data?.type
  const port = event.ports[0]
  if (!port || !event.source || !inScope(event.source)) return
  if (type === 'check-offline') {
    event.waitUntil((async () => {
      const markers = await Promise.all([verified, active].map(key => caches.match(key, { cacheName })))
      port.postMessage(markers.every(Boolean))
    })().catch(() => port.postMessage(false)))
    return
  }
  if (type !== 'check-update' && type !== 'apply-update') return
  event.waitUntil((async () => {
    if (!self.registration.waiting || activationRequested) return port.postMessage(false)
    if (type === 'check-update') return port.postMessage(await soleClient(event.source))

    activationRequested = true
    try {
      const cache = await caches.open(cacheName)
      const files = await cache.keys()
      const paths = new Set(files.map(file => new URL(file.url).pathname))
      if (![...assets.keys()].every(path => paths.has(path))) return port.postMessage(false)
      await cache.put(retained, new Response())
      if (!await soleClient(event.source) || Date.now() >= event.data.deadline) return port.postMessage(false)
      await self.skipWaiting()
      port.postMessage(true)
    } finally {
      activationRequested = false
    }
  })().catch(() => port.postMessage(false)))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    const forced = await cache.match(retained)
    const clients = forced ? await appClients() : []
    const keys = await caches.keys()
    await cache.put(active, new Response())
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName).map(async key => {
      if (forced) {
        const previous = await caches.open(key)
        const wasActive = await previous.delete(active)
        const pins = await Promise.all(clients.map(client => previous.match(cacheKey(client.id))))
        if (wasActive || pins.some(Boolean)) return
      }
      await caches.delete(key)
    }))
  })())
})

async function navigate(event) {
  const cache = await caches.open(cacheName)
  const page = await cache.match(index)
  if (!page) return fetch(event.request)
  if (event.resultingClientId) await cache.put(cacheKey(event.resultingClientId), new Response())
  return page
}

const clientCaches = new Map()

async function findClientCache(id) {
  if (!id) return cacheName
  if (await caches.match(cacheKey(id), { cacheName })) return cacheName
  if (!await caches.match(retained, { cacheName })) return cacheName
  for (const name of await caches.keys()) {
    if (name.startsWith(cachePrefix) && await caches.match(cacheKey(id), { cacheName: name })) return name
  }
  return cacheName
}

async function serve(event, path) {
  const id = event.clientId
  if (!clientCaches.has(id)) clientCaches.set(id, findClientCache(id))
  const name = await clientCaches.get(id)
  return await caches.match(path, { cacheName: name }) ?? fetch(event.request)
}

self.addEventListener('fetch', event => {
  const { request } = event
  const { origin, pathname } = new URL(request.url)
  if (request.method !== 'GET' || origin !== self.location.origin) return
  if (request.mode === 'navigate' && (pathname === build.base || pathname === index)) {
    event.respondWith(navigate(event))
  } else if (assets.has(pathname) || pathname.startsWith(build.base + 'assets/')) {
    event.respondWith(serve(event, pathname))
  }
})
