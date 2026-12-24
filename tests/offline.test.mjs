import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { chromium, webkit } from 'playwright'
import { build } from 'vite'

const production = '/mahjong5/'
const preview = '/mahjong5/test/pr-12/'
const contentTypes = {
  html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml',
  png: 'image/png', ico: 'image/x-icon', webmanifest: 'application/manifest+json',
}
const ready = 'オフラインでも遊べます'
let browser, server, origin, original, updated, third, originalPreview, updatedPreview, thirdPreview
let previewFiles, productionFiles, failedAsset, holdAsset

async function files(mode, publicDir) {
  const { output } = await build({ mode, publicDir, logLevel: 'error', build: { write: false } })
  return new Map(output.map(file => [file.fileName, file.type === 'asset' ? file.source : file.code]))
}

before(async () => {
  process.env.VITE_TEST_PR = '12'
  process.env.VITE_TEST_SHA = '0123456789abcdef'
  process.env.VITE_BUILD_SHA = 'abcdef0123456789'
  original = await files('production')
  const updatedPublic = await mkdtemp(join(tmpdir(), 'mahjong5-public-'))
  try {
    await cp(new URL('../public/', import.meta.url), updatedPublic, { recursive: true })
    const manifestPath = join(updatedPublic, 'manifest.webmanifest')
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
    await writeFile(manifestPath, JSON.stringify({ ...manifest, name: 'Mahjong5 Updated' }))
    process.env.VITE_BUILD_SHA = 'bcdef0123456789a'
    updated = await files('production', updatedPublic)
    process.env.VITE_BUILD_SHA = 'cdef0123456789ab'
    third = await files('production', updatedPublic)
  } finally {
    await rm(updatedPublic, { recursive: true, force: true })
  }
  process.env.VITE_BUILD_SHA = 'abcdef0123456789'
  originalPreview = await files('pages-test')
  process.env.VITE_TEST_SHA = 'fedcba9876543210'
  updatedPreview = await files('pages-test')
  process.env.VITE_TEST_SHA = '7654321fedcba987'
  thirdPreview = await files('pages-test')
  process.env.VITE_TEST_SHA = '0123456789abcdef'
  server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url, origin)
    const base = pathname.startsWith(preview) ? preview : production
    const file = pathname.slice(base.length) || 'index.html'
    if (holdAsset && file.startsWith('assets/sou9-')) await holdAsset
    if (failedAsset && file.startsWith('assets/sou9-')) {
      if (failedAsset === 'disconnect') return request.socket.destroy()
      response.writeHead(200, { 'Cache-Control': 'no-store', 'Content-Type': 'image/svg+xml' })
      return response.end('<svg xmlns="http://www.w3.org/2000/svg"/>')
    }
    const content = (base === preview ? previewFiles : productionFiles).get(file)
    response.writeHead(content === undefined ? 404 : 200, {
      'Cache-Control': 'no-store', 'Content-Type': contentTypes[file.split('.').at(-1)] ?? 'text/plain',
    })
    response.end(content)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${server.address().port}`
  const browserType = process.env.PLAYWRIGHT_BROWSER === 'webkit' ? webkit : chromium
  browser = await browserType.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH || undefined,
  })
})

after(async () => {
  await browser?.close()
  if (server) await new Promise(resolve => server.close(resolve))
})

async function fresh(run, options) {
  productionFiles = original
  previewFiles = originalPreview
  failedAsset = undefined
  const context = await browser.newContext({ reducedMotion: 'no-preference', ...options })
  try {
    await run(context, await context.newPage())
  } finally {
    await context.close()
  }
}

function waitStatus(page, status = ready) {
  return page.waitForFunction(expected => document.querySelector('#offline-status')?.textContent === expected, status)
}

async function selectHandSize(page, size) {
  await page.click('#open-settings')
  await page.getByRole('radio', { name: `${size} 枚`, exact: true }).check()
  await page.keyboard.press('Escape')
}

async function useWalls(context, walls, holdTones = false) {
  await context.addInitScript(({ walls, holdTones }) => {
    const swaps = walls.flatMap(ids => {
      const wall = [...ids, ...Array.from({ length: 40 }, (_, id) => id).filter(id => !ids.includes(id))]
      const randomValues = []
      for (let i = wall.length - 1; i > 0; i--) {
        randomValues.push((wall[i] + .5) / (i + 1))
        const removed = wall[i]
        for (let j = 0; j < i; j++) if (wall[j] === i) wall[j] = removed
      }
      return randomValues
    })
    const random = Math.random
    Math.random = () => swaps.shift() ?? random()
    window.tones = []
    window.toneSchedules = []
    const envelopes = new WeakMap()
    const oscillatorGains = new WeakMap()
    for (const method of ['setValueAtTime', 'exponentialRampToValueAtTime', 'linearRampToValueAtTime']) {
      const schedule = AudioParam.prototype[method]
      AudioParam.prototype[method] = function (value, time) {
        const events = envelopes.get(this) ?? []
        events.push({ method, value, time })
        envelopes.set(this, events)
        return schedule.call(this, value, time)
      }
    }
    const connect = OscillatorNode.prototype.connect
    OscillatorNode.prototype.connect = function (destination, ...args) {
      if (destination instanceof GainNode) oscillatorGains.set(this, destination.gain)
      return connect.call(this, destination, ...args)
    }
    const start = OscillatorNode.prototype.start
    const stop = OscillatorNode.prototype.stop
    window.canceledTones = 0
    OscillatorNode.prototype.start = function (...args) {
      window.tones.push(this.frequency.value)
      window.toneSchedules.push({
        pitch: this.frequency.value, start: args[0], envelope: envelopes.get(oscillatorGains.get(this)),
      })
      return start.apply(this, holdTones ? [] : args)
    }
    OscillatorNode.prototype.stop = function (...args) {
      if (!args.length) window.canceledTones++
      return stop.apply(this, holdTones && args.length ? [this.context.currentTime + 3601] : args)
    }
  }, { walls, holdTones })
}

async function assertPlayFits(page, action) {
  const selectors = ['.top', '#discards .tile', '#hand', ...(action ? [action] : [])]
  assert.deepEqual(await page.evaluate(selectors => {
    const outside = selectors.filter(selector => [...document.querySelectorAll(selector)].some(element => {
      const { top, bottom, left, right } = element.getBoundingClientRect()
      return top < 0 || bottom > innerHeight || left < 0 || right > innerWidth
    }))
    return { outside, scroll: document.documentElement.scrollHeight - innerHeight }
  }, selectors), { outside: [], scroll: 0 })
  if (action) assert.ok(await page.locator(action).isVisible())
}

test('GA4 は公開版で確定した局だけを順番に計測する', () => fresh(async (context, page) => {
  const measurementId = 'G-MOCK68'
  process.env.VITE_GA_MEASUREMENT_ID = measurementId
  let trackedProduction, trackedPreview, otherPreview, development
  try {
    trackedProduction = await files('production')
    trackedPreview = await files('pages-test')
    development = await files('development')
    process.env.VITE_TEST_PR = '13'
    otherPreview = await files('pages-test')
  } finally {
    process.env.VITE_TEST_PR = '12'
    delete process.env.VITE_GA_MEASUREMENT_ID
  }
  const deployed = 'https://akiplaylab.github.io'
  let assets = trackedProduction
  let base = production
  let requests = 0
  let blocked = false
  let pendingTag
  const automaticEvents = []
  const bundlesByBase = new Map()
  await context.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin === 'https://www.googletagmanager.com') {
      requests++
      assert.equal(url.searchParams.get('id'), measurementId)
      if (blocked) return route.abort()
      await pendingTag
      return route.fulfill({ contentType: 'text/javascript', body: `
        window.mockTagLoaded = true
        window.mockAutomaticEvent = () => window['ga-disable-${measurementId}']
          ? Promise.resolve()
          : fetch('https://www.google-analytics.com/g/collect?en=scroll', { mode: 'no-cors' })
      ` })
    }
    if (url.origin === 'https://www.google-analytics.com') {
      automaticEvents.push(url.searchParams.get('en'))
      return route.fulfill({ status: 204 })
    }
    const matchedBase = [...bundlesByBase.keys()].find(prefix => url.pathname.startsWith(prefix))
    const file = route.request().resourceType() === 'document'
      ? 'index.html' : url.pathname.slice((matchedBase ?? base).length)
    const body = (bundlesByBase.get(matchedBase) ?? assets).get(file)
    return route.fulfill({
      status: body === undefined ? 404 : 200,
      contentType: contentTypes[file.split('.').at(-1)] ?? 'text/plain',
      body,
    })
  })
  const candidate = [4, 8, 12, 16, 20, 24, 28, 32, 17]
  await useWalls(context, [[0, 4, 8, 12, 13], candidate, candidate, candidate])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const events = () => page.evaluate(() => (window.dataLayer ?? [])
    .filter(entry => entry[0] === 'event').map(entry => entry[1]))
  await page.addInitScript(() => {
    if (location.search !== '?offline') return
    let online = false
    Object.defineProperty(navigator, 'onLine', { get: () => online })
    window.setMockOnline = value => {
      online = value
      dispatchEvent(new Event(value ? 'online' : 'offline'))
    }
  })
  const setOnline = value => page.evaluate(value => window.setMockOnline(value), value)
  await page.goto(deployed + production)
  await page.waitForFunction(() => window.mockTagLoaded)
  assert.deepEqual(await events(), ['page_view'])
  assert.deepEqual(await page.evaluate(() => [...window.dataLayer.find(entry => entry[0] === 'config')]), [
    'config', measurementId, {
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      send_page_view: false,
    },
  ])
  await page.click('#play')
  assert.match(await page.locator('#status').textContent(), /ツモ/)
  await page.click('#back')
  await page.click('#open-challenge')
  await page.click('#challenge-goals [data-goal="yakuman"]')
  const reachCandidate = async () => {
    for (const id of [20, 24, 28, 32]) await page.locator(`#hand button[data-id="${id}"]`).press('Enter')
    assert.match(await page.locator('#status').textContent(), /和了可能/)
  }
  await reachCandidate()
  assert.deepEqual(await events(), ['page_view', 'round_start', 'round_end', 'round_start'])
  await page.locator('#hand button[data-id="17"]').press('Enter')
  assert.match(await page.locator('#status').textContent(), /流局/)
  await page.click('#again')
  await reachCandidate()
  await page.click('#accept-win')
  await page.click('#again')
  await reachCandidate()
  await page.click('#back')
  const expected = ['page_view', 'round_start', 'round_end', 'round_start', 'round_end',
    'round_start', 'round_end', 'round_start']
  assert.deepEqual(await events(), expected)

  await context.setOffline(true)
  await page.click('#challenge-goals [data-goal="yakuman"]')
  await page.click('#back')
  await context.setOffline(false)
  assert.deepEqual(await events(), expected)
  assert.equal(requests, 1)

  for (const [url, bundle, prefix] of [
    [origin + production, trackedProduction, production],
    [deployed + preview, trackedPreview, preview],
    [deployed + production, original, production],
    [deployed + production, development, '/'],
  ]) {
    assets = bundle
    base = prefix
    await page.goto(url + '?offline')
    await page.click('#play')
    await setOnline(true)
    await page.click('#back')
    await page.click('#play')
    assert.deepEqual(await events(), [], `unexpected events at ${url} (base ${prefix})`)
    assert.equal(requests, 1, `unexpected tag request at ${url} (base ${prefix})`)
  }

  blocked = true
  assets = trackedProduction
  base = production
  await page.goto(deployed + production + 'index.html')
  await page.click('#play')
  assert.equal(requests, 2)
  assert.deepEqual(await events(), [])
  assert.ok(await page.locator('#hand .tile').first().isVisible())
  await context.setOffline(true)
  await context.setOffline(false)
  await page.click('#back')
  await page.click('#play')
  assert.equal(requests, 2)
  assert.deepEqual(await events(), [])

  blocked = false
  const { promise, resolve } = Promise.withResolvers()
  pendingTag = promise
  try {
    await page.goto(deployed + production + '?offline')
    await page.click('#play')
    assert.match(await page.locator('#status').textContent(), /ツモ/)
    await page.click('#back')
    assert.equal(requests, 2)
    assert.deepEqual(await events(), [])
    const tagRequested = page.waitForRequest('https://www.googletagmanager.com/**')
    await setOnline(true)
    await tagRequested
    await page.click('#play')
    await page.click('#back')
    await setOnline(false)
    await page.click('#play')
    await page.click('#back')
    await setOnline(true)
    await page.click('#play')
    for (const id of [20, 24, 28, 32]) await page.locator(`#hand button[data-id="${id}"]`).press('Enter')
    assert.match(await page.locator('#status').textContent(), /ツモ/)
  } finally {
    resolve()
  }
  await page.waitForFunction(() => window.mockTagLoaded)
  assert.deepEqual(await events(), ['page_view'])
  await setOnline(false)
  await setOnline(true)
  await page.click('#again')
  assert.deepEqual(await events(), ['page_view', 'round_start'])
  assert.equal((await events()).filter(event => event === 'page_view').length, 1)
  assert.equal(requests, 3)

  const analytics = page.getByRole('group', { name: 'アクセス解析' })
  const on = analytics.getByRole('radio', { name: 'ON' })
  const off = analytics.getByRole('radio', { name: 'OFF' })
  await page.click('#open-settings')
  assert.ok(await on.isChecked())
  const remaining = await page.locator('#remaining').textContent()
  await on.press('ArrowRight')
  assert.ok(await off.isChecked())
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#remaining').textContent(), remaining)
  await page.evaluate(() => window.mockAutomaticEvent())
  await page.click('#back')
  assert.equal((await events()).at(-1), 'round_start')
  assert.deepEqual(automaticEvents, [])

  await page.goto(deployed + production)
  await page.click('#open-settings')
  assert.ok(await off.isChecked())
  assert.equal(requests, 3)
  assert.deepEqual(await events(), [])

  const delayed = Promise.withResolvers()
  pendingTag = delayed.promise
  try {
    const requested = page.waitForRequest('https://www.googletagmanager.com/**')
    await on.check()
    await requested
    await page.keyboard.press('Escape')
    await page.click('#play')
    await page.click('#open-settings')
    await off.check()
  } finally {
    delayed.resolve()
  }
  await page.waitForFunction(() => window.mockTagLoaded)
  await page.evaluate(() => window.mockAutomaticEvent())
  assert.deepEqual(await events(), [])
  assert.deepEqual(automaticEvents, [])
  await context.setOffline(true)
  await on.check()
  assert.deepEqual(await events(), [])
  await context.setOffline(false)
  await page.waitForFunction(() => window.dataLayer.some(entry => entry[1] === 'page_view'))
  await off.check()
  await page.evaluate(() => window.mockAutomaticEvent())
  assert.deepEqual(automaticEvents, [])
  await on.check()
  await page.evaluate(() => window.mockAutomaticEvent())
  assert.deepEqual(automaticEvents, ['scroll'])
  await page.keyboard.press('Escape')
  await page.click('#back')
  await page.click('#play')
  assert.deepEqual(await events(), ['page_view', 'round_start'])
  assert.equal(requests, 4)

  assets = trackedPreview
  base = preview
  await page.goto(deployed + preview)
  await page.click('#open-settings')
  assert.ok(await on.isChecked())
  await off.check()
  await page.reload()
  await page.click('#open-settings')
  assert.ok(await off.isChecked())
  assert.deepEqual(await page.evaluate(() => [
    localStorage.getItem('mahjong5.analytics'),
    localStorage.getItem('mahjong5.test.pr-12.analytics'),
  ]), ['on', 'off'])
  assert.deepEqual(await events(), [])
  assert.equal(requests, 4)
  assets = trackedProduction
  base = production
  await page.goto(deployed + production)
  await page.waitForFunction(() => window.mockTagLoaded)
  await page.click('#open-settings')
  assert.ok(await on.isChecked())
  assert.deepEqual(await events(), ['page_view'])
  assert.equal(requests, 5)

  const otherPreviewPath = '/mahjong5/test/pr-13/'
  bundlesByBase.set(preview, trackedPreview)
  bundlesByBase.set(otherPreviewPath, otherPreview)
  bundlesByBase.set(production, trackedProduction)
  const second = await context.newPage()
  const previewTab = await context.newPage()
  const otherPreviewTab = await context.newPage()
  const analyticsRadio = (tab, label) => tab.getByRole('group', { name: 'アクセス解析' })
    .getByRole('radio', { name: label })
  const waitSelection = (tab, allowed) => tab.waitForFunction(value =>
    document.querySelector('#analytics input:checked')?.value === String(value), allowed)
  const waitMeasurement = (tab, allowed) => tab.waitForFunction(({ measurementId, allowed }) =>
    window[`ga-disable-${measurementId}`] === !allowed, { measurementId, allowed })
  await second.goto(deployed + production)
  await second.waitForFunction(() => window.dataLayer?.some(entry => entry[1] === 'page_view'))
  await second.click('#play')
  await second.click('#open-settings')
  await second.locator('#sound').getByLabel('OFF', { exact: true }).check()
  const secondHand = await second.locator('#hand [data-id]').evaluateAll(tiles => tiles.map(tile => tile.dataset.id))
  const secondEvents = () => second.evaluate(() => window.dataLayer
    .filter(entry => entry[0] === 'event').map(entry => entry[1]))
  const secondEventsBeforeSwitching = await secondEvents()
  assert.deepEqual(secondEventsBeforeSwitching.slice(0, 2), ['page_view', 'round_start'])
  for (const tab of [page, second]) {
    await tab.evaluate(() => {
      window.analyticsWrites = []
      const setItem = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (key === 'mahjong5.analytics') window.analyticsWrites.push(value)
        return setItem.call(this, key, value)
      }
    })
  }

  for (const [source, receiver, allowed] of [
    [page, second, false], [second, page, true], [second, page, false], [page, second, true],
  ]) {
    const sent = automaticEvents.length
    await analyticsRadio(source, allowed ? 'ON' : 'OFF').check()
    await waitSelection(receiver, allowed)
    await waitMeasurement(receiver, allowed)
    await receiver.evaluate(() => window.mockAutomaticEvent())
    assert.equal(automaticEvents.length, sent + Number(allowed))
  }
  assert.deepEqual(await page.evaluate(() => window.analyticsWrites), ['off', 'on'])
  assert.deepEqual(await second.evaluate(() => window.analyticsWrites), ['on', 'off'])
  assert.equal(await page.locator('#sound').getByLabel('ON', { exact: true }).isChecked(), true)
  assert.equal(await second.locator('#sound').getByLabel('OFF', { exact: true }).isChecked(), true)
  assert.deepEqual(await second.locator('#hand [data-id]').evaluateAll(tiles => tiles.map(tile => tile.dataset.id)), secondHand)
  assert.deepEqual(await events(), ['page_view'])
  assert.deepEqual(await secondEvents(), secondEventsBeforeSwitching)
  assert.equal(requests, 6)

  await previewTab.goto(deployed + preview)
  await otherPreviewTab.goto(deployed + otherPreviewPath)
  for (const tab of [previewTab, otherPreviewTab]) await tab.click('#open-settings')
  assert.ok(await analyticsRadio(previewTab, 'OFF').isChecked())
  assert.ok(await analyticsRadio(otherPreviewTab, 'ON').isChecked())
  await analyticsRadio(previewTab, 'ON').check()
  await analyticsRadio(otherPreviewTab, 'OFF').check()
  await analyticsRadio(page, 'OFF').check()
  await waitSelection(second, false)
  await waitMeasurement(second, false)
  assert.ok(await analyticsRadio(previewTab, 'ON').isChecked())
  assert.ok(await analyticsRadio(otherPreviewTab, 'OFF').isChecked())
  await previewTab.evaluate(() => localStorage.removeItem('mahjong5.analytics'))
  await waitSelection(page, true)
  await waitSelection(second, true)
  await waitMeasurement(page, true)
  await waitMeasurement(second, true)
  assert.equal(await page.evaluate(() => localStorage.getItem('mahjong5.analytics')), null)

  await analyticsRadio(page, 'OFF').check()
  await waitSelection(second, false)
  await previewTab.evaluate(() => localStorage.clear())
  for (const tab of [page, second, otherPreviewTab]) await waitSelection(tab, true)
  for (const tab of [page, second]) await waitMeasurement(tab, true)
  assert.deepEqual(await page.evaluate(() => window.analyticsWrites), ['off', 'on', 'off', 'off'])
  assert.deepEqual(await second.evaluate(() => window.analyticsWrites), ['on', 'off'])
  assert.equal(await page.evaluate(() => localStorage.length), 0)
  assert.equal(requests, 6)
}, { serviceWorkers: 'block' }))

test('役一覧を狭い画面から PC まで内部スクロールでき、設定とは同時に開かない', () => fresh(async (context, page) => {
  await page.goto(origin + production)
  const open = page.getByRole('button', { name: '役一覧' })
  const dialog = page.getByRole('dialog', { name: '役一覧' })
  const close = dialog.getByRole('button', { name: '閉じる' })
  const scroll = dialog.getByRole('region')
  await page.click('#open-challenge')
  for (const [width, height] of [[320, 568], [375, 630], [768, 900], [1280, 900]]) {
    await page.setViewportSize({ width, height })
    const header = await Promise.all(['#back', '.top h1', '#open-yaku', '#open-settings']
      .map(selector => page.locator(selector).boundingBox()))
    assert.ok(header.every((box, index) => box.x >= (index ? header[index - 1].x + header[index - 1].width : 0)
      && box.x + box.width <= width))
    await open.press('Enter')
    assert.equal(await close.evaluate(button => button === document.activeElement), true)
    assert.deepEqual(await dialog.locator('h3').allTextContents(), ['1 翻', '2 翻', '3 翻', '役満'])
    assert.equal(await dialog.locator('article').count(), 11)
    await page.locator('#open-settings').evaluate(button => button.click())
    assert.equal(await page.locator('#settings').isHidden(), true)
    if (width === 375) {
      const session = await context.newCDPSession(page)
      const region = await scroll.boundingBox()
      await session.send('Input.synthesizeScrollGesture', {
        x: Math.round(region.x + region.width / 2), y: Math.round(region.y + region.height / 2),
        yDistance: -180, gestureSourceType: 'touch',
      })
      await page.waitForFunction(() => document.querySelector('#yaku-scroll').scrollTop > 0)
      await session.detach()
    }
    await page.keyboard.press('Tab')
    assert.equal(await scroll.evaluate(region => region === document.activeElement), true)
    await page.keyboard.press('End')
    await page.waitForFunction(() => {
      const region = document.querySelector('#yaku-scroll')
      return region.scrollTop > 0 && region.scrollHeight - region.scrollTop - region.clientHeight <= 1
    })
    const bounds = await close.boundingBox()
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= height)
    assert.deepEqual(await page.evaluate(() => [
      document.documentElement.scrollWidth, document.documentElement.scrollHeight, scrollX, scrollY,
    ]), [width, height, 0, 0])
    await page.keyboard.press('Escape')
    assert.equal(await open.evaluate(button => button === document.activeElement), true)
  }
  await page.click('#open-settings')
  await open.evaluate(button => button.click())
  assert.equal(await dialog.isHidden(), true)
}))

test('PR プレビューの役一覧はオフラインで牌種と対局状態を維持する', () => fresh(async (context, page) => {
  await useWalls(context, [[0, 4, 8, 12, 16, 20, 24, 28, 32], [4, 8, 12, 16, 20, 17]])
  await page.setViewportSize({ width: 375, height: 630 })
  await page.goto(origin + preview)
  await waitStatus(page)
  await page.reload()
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.reload()
  await waitStatus(page)
  const dialog = page.getByRole('dialog', { name: '役一覧' })
  const snapshot = () => page.evaluate(() => ({
    visible: ['home', 'challenge', 'game', 'accept-win', 'again'].filter(id => !document.getElementById(id).hidden),
    tiles: [...document.querySelectorAll('#hand .tile, #discards .tile')].map(tile => tile.dataset.id),
    round: ['remaining', 'challenge-goal', 'result', 'status', 'waits', 'wins', 'achievements']
      .map(id => document.getElementById(id).textContent),
    storage: Object.entries(localStorage).sort(),
  }))
  async function checkGuide(suit) {
    const before = await snapshot()
    await page.click('#open-yaku')
    const images = await dialog.locator('.yaku-tiles img').evaluateAll(async images => {
      await Promise.all(images.map(image => image.decode()))
      return images.map(image => new URL(image.src).pathname)
    })
    assert.equal(images.length, 55)
    assert.ok(images.every(path => path.startsWith(preview + 'assets/' + suit) || path.startsWith(preview + 'assets/ji7')))
    await dialog.getByRole('button', { name: '閉じる' }).click()
    assert.equal(await page.locator('#open-yaku:focus').count(), 1)
    assert.deepEqual(await snapshot(), before)
  }
  await checkGuide('man')
  for (const [label, suit] of [['筒子', 'pin'], ['索子', 'sou']]) {
    await page.click('#open-settings')
    await page.getByRole('radio', { name: label }).check()
    await page.keyboard.press('Escape')
    await checkGuide(suit)
  }
  await page.click('#play')
  await page.click('#hand button.drawn')
  await checkGuide('sou')
  for (let index = 0; index < 4; index++) await page.click('#hand button.drawn')
  assert.equal(await page.locator('#again').isVisible(), true)
  await checkGuide('sou')
  await page.click('#back')
  await page.click('#open-challenge')
  await checkGuide('sou')
  await page.click('[data-goal="threeHan"]')
  await checkGuide('sou')
  await page.click('#hand button.drawn')
  assert.equal(await page.locator('#accept-win').isVisible(), true)
  await checkGuide('sou')
  await page.click('#accept-win')
  assert.equal(await page.locator('#again').isVisible(), true)
  await checkGuide('sou')
}))

test('横向きスマートフォンで開始・目標選択・流局・和了操作が収まる', () => fresh(async (context, page) => {
  await useWalls(context, [
    [0, 8, 20, 32, 4], [0, 1, 4, 8, 20, 2], [0, 8, 20, 32, 4],
    [0, 1, 12, 13, 24, 25, 32, 4], [0, 1, 2, 32, 33, 34, 36, 16, 37],
  ])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 812, height: 375 })
  await page.goto(origin + preview)
  const viewports = [[812, 375], [780, 360], [568, 320], [812, 280]]

  async function assertControlsFit(selectors) {
    assert.deepEqual(await page.evaluate(selectors => {
      const outside = selectors.filter(selector => [...document.querySelectorAll(selector)].some(element => {
        const { top, bottom, left, right } = element.getBoundingClientRect()
        return top < 0 || bottom > innerHeight || left < 0 || right > innerWidth
      }))
      return { outside, width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight }
    }, selectors), { outside: [], ...page.viewportSize() })
  }

  async function assertHandPosition(action) {
    await assertControlsFit(['.top-title', '.top-actions', '#game .stats', '#discards .tile', '#hand .tile', ...(action ? [action] : [])])
    const layout = await page.evaluate(action => {
      const board = document.querySelector('.play-area').getBoundingClientRect()
      const hand = document.querySelector('#hand').getBoundingClientRect()
      const tiles = [...document.querySelectorAll('#hand .tile')].map(tile => tile.getBoundingClientRect())
      const left = Math.min(...tiles.map(tile => tile.left))
      const right = Math.max(...tiles.map(tile => tile.right))
      const header = ['.top-title', '#game .stats', '.top-actions'].map(selector => document.querySelector(selector).getBoundingClientRect())
      const button = action && document.querySelector(action).getBoundingClientRect()
      return {
        centerOffset: (left + right) / 2 - innerWidth / 2,
        topOffset: document.querySelector('.tray').getBoundingClientRect().top - board.top,
        bottomOffset: board.bottom - document.querySelector('#player').getBoundingClientRect().bottom,
        handTop: hand.top,
        headerFits: header[0].right <= header[1].left && header[1].right <= header[2].left,
        actionBelow: !button || (button.top >= hand.bottom && Math.abs(button.left + button.width / 2 - innerWidth / 2) < 2),
      }
    }, action)
    assert.ok(Math.abs(layout.centerOffset) < 2, '手牌が画面中央にある')
    const inset = Math.min(24, Math.max(8, page.viewportSize().height * .06))
    assert.ok(Math.abs(layout.topOffset - inset) < 1, '捨て牌の上に余白がある')
    assert.ok(Math.abs(layout.bottomOffset - inset) < 1, '操作領域の下に余白がある')
    assert.ok(layout.headerFits, '戻る・残りツモ・設定が重ならない')
    if (action) assert.ok((await page.locator(action).boundingBox()).height >= 44)
    assert.ok(layout.actionBelow, '操作ボタンが手牌の下部中央にある')
    return layout.handTop
  }

  for (const [size, draws] of [[5, 36], [8, 33]]) {
    await selectHandSize(page, size)
    await page.click('#open-settings')
    await page.locator('#draw-limit input[value="all"]').check()
    await page.keyboard.press('Escape')
    for (const [width, height] of viewports) {
      await page.setViewportSize({ width, height })
      await assertControlsFit(['.top button:not([hidden])', '#home-tiles .tile', '#home .primary-button'])
      await page.click('#open-challenge')
      await assertControlsFit(['.top button:not([hidden])', '#challenge-goals button'])
      await page.click('#back')
    }

    await page.click('#play')
    const drawn = page.locator('#hand button.drawn')
    const hand = page.locator('#hand .tile')
    const ids = await hand.evaluateAll(tiles => tiles.map(tile => tile.dataset.id))
    assert.equal(ids.length, size)
    const remaining = await page.locator('#remaining').textContent()
    await page.setViewportSize({ width: 375, height: 630 })
    await page.setViewportSize({ width: 812, height: 280 })
    assert.deepEqual(await hand.evaluateAll(tiles => tiles.map(tile => tile.dataset.id)), ids)
    assert.equal(await page.locator('#remaining').textContent(), remaining)
    const initial = []
    for (const [width, height] of viewports) {
      await page.setViewportSize({ width, height })
      initial.push(await assertHandPosition())
    }
    for (let draw = 0; draw < draws; draw++) await drawn.press('Enter')
    assert.equal(await page.locator('#discards .tile').count(), draws)
    assert.match(await page.locator('#status').textContent(), /流局/)
    for (const [index, [width, height]] of viewports.entries()) {
      await page.setViewportSize({ width, height })
      await assertPlayFits(page, '#again')
      assert.ok(Math.abs(await assertHandPosition('#again') - initial[index]) < 2, '流局で手牌の高さを変えない')
    }
    await page.click('#back')

    await page.click('#open-challenge')
    await page.locator('[data-goal="yakuman"]').click()
    const challengeInitial = []
    for (const [width, height] of viewports) {
      await page.setViewportSize({ width, height })
      challengeInitial.push(await assertHandPosition())
    }
    await drawn.press('Enter')
    await assertPlayFits(page, '#accept-win')
    for (const [index, [width, height]] of viewports.entries()) {
      await page.setViewportSize({ width, height })
      assert.ok(Math.abs(await assertHandPosition('#accept-win') - challengeInitial[index]) < 2, '和了候補で手牌の高さを変えない')
    }
    await page.click('#accept-win')
    await assertPlayFits(page, '#again')
    await assertControlsFit(['#hand .tile', '#again', '#result', '#legend'])
    for (const [index, [width, height]] of viewports.entries()) {
      await page.setViewportSize({ width, height })
      assert.ok(Math.abs(await assertHandPosition('#again') - challengeInitial[index]) < 2, '和了で手牌の高さを変えない')
    }
    await page.click('#again')
    await assertHandPosition()
    await page.click('#back')
    await page.click('#back')
  }
}))

test('375 × 630 で全ツモ上限の捨て牌と流局の操作を収める', () => fresh(async (context, page) => {
  const limits = [[5, 5], [10, 10], [15, 15], [20, 20], ['all', 36]]
  await useWalls(context, Array.from({ length: limits.length * 2 }, () => [0, 8, 20, 32, 4]))
  await page.setViewportSize({ width: 375, height: 630 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(origin + preview)
  for (const [limit, draws] of limits) {
    await page.click('#open-settings')
    await page.locator(`#draw-limit input[value="${limit}"]`).check()
    await page.keyboard.press('Escape')
    for (const challenge of [false, true]) {
      if (challenge) {
        await page.click('#open-challenge')
        await page.getByRole('button', { name: '役満', exact: true }).click()
      } else {
        await page.click('#play')
      }
      const initial = await page.locator('#hand').boundingBox()
      await assertPlayFits(page)
      for (let draw = 0; draw < draws; draw++) await page.locator('#hand button.drawn').press('Enter')
      assert.equal(await page.locator('#discards .tile').count(), draws)
      assert.match(await page.locator('#status').textContent(), /流局/)
      await assertPlayFits(page, '#again')
      assert.ok(Math.abs((await page.locator('#hand').boundingBox()).y - initial.y) < 2)
      await page.setViewportSize({ width: 812, height: 280 })
      await assertPlayFits(page, '#again')
      await page.setViewportSize({ width: 375, height: 630 })
      await page.click('#back')
      if (challenge) {
        assert.equal(await page.locator('#challenge').isVisible(), true)
        await page.click('#back')
      }
    }
  }
}))

test('375 × 630 で本番と PR の配置が一致し、設定の最下部にバージョンが出る', () => fresh(async (context, page) => {
  const wall = [0, 1, 4, 8, 20, 2]
  await useWalls(context, [wall])
  await page.setViewportSize({ width: 375, height: 630 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const positions = []
  for (const base of [production, preview]) {
    await page.goto(origin + base)
    const stamp = page.locator('#build-version')
    const homePosition = await page.locator('.table').boundingBox()
    assert.equal(await stamp.isVisible(), false)
    await page.click('#open-settings')
    assert.equal(await stamp.isVisible(), true)
    assert.equal(await page.locator('#settings .settings-footer > :last-child').getAttribute('id'), 'build-version')
    if (base === preview) {
      assert.equal(await stamp.innerText(), 'バージョン 0123456\nTEST · PR #12')
      assert.equal(await page.locator('meta[name="robots"]').getAttribute('content'), 'noindex')
    } else {
      assert.equal(await stamp.innerText(), 'バージョン abcdef0')
      assert.equal(await page.locator('meta[name="robots"]').count(), 0)
    }
    await page.keyboard.press('Escape')
    await page.click('#play')
    await assertPlayFits(page)
    positions.push([homePosition, await page.locator('#hand').boundingBox()])
    await page.locator('#hand button.drawn').press('Enter')
    assert.equal(await page.locator('#status').textContent(), 'ツモ！')
    await assertPlayFits(page, '#again')
  }
  assert.deepEqual(positions[0], positions[1])
}))

test('PC と iPhone 12 mini 相当の画面でプライバシーリンクを操作できる', () => fresh(async (context, page) => {
  const policyUrl = 'https://akiplaylab.github.io/privacy/'
  await context.route(policyUrl, route => route.fulfill({ body: 'AkiPlayLab Privacy Policy' }))

  for (const viewport of [{ width: 1280, height: 800 }, { width: 375, height: 630 }]) {
    await page.setViewportSize(viewport)
    await page.goto(origin + production)
    await page.click('#open-settings')
    const settings = page.locator('#settings')

    const link = settings.getByRole('link', { name: 'プライバシーポリシー' })
    const linkBox = await link.boundingBox()

    const settingsBox = await settings.boundingBox()
    assert.ok(linkBox.width >= 44 && linkBox.height >= 44)

    assert.ok(linkBox.x + linkBox.width <= settingsBox.x + settingsBox.width)

    await link.focus()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    assert.equal(await link.evaluate(element => element.matches(':focus-visible')), true)
    const popupPromise = page.waitForEvent('popup')
    await page.keyboard.press('Enter')
    const popup = await popupPromise
    await popup.waitForURL(policyUrl)
    await popup.close()
    assert.equal(await settings.isVisible(), true)
    await page.keyboard.press('Escape')
    assert.equal(await settings.isVisible(), false)
  }
}))

test('SHA 未指定の本番・PR ビルドは設定ダイアログにローカルビルドと表示する', async () => {
  for (const [mode, variable] of [['production', 'VITE_BUILD_SHA'], ['pages-test', 'VITE_TEST_SHA']]) {
    const sha = process.env[variable]
    delete process.env[variable]
    try {
      const output = await files(mode)
      assert.match(output.get('index.html'), /<dialog id="settings"[\s\S]*<p id="build-version"><span>ローカルビルド<\/span>/)
      if (mode === 'pages-test') assert.match(output.get('index.html'), />TEST · PR #12<\/span>/)
    } finally {
      process.env[variable] = sha
    }
  }
})

test('チャレンジをオフラインで開始・再プレイし、確定した和了と達成だけを記録する', () => fresh(async (context, page) => {
  const candidateDeal = [4, 8, 12, 16, 20, 24, 28, 32, 17]
  await useWalls(context, [candidateDeal, candidateDeal, [0, 1, 2, 32, 20, 33], candidateDeal])
  await page.addInitScript(() => {
    if (localStorage.getItem('mahjong5.wins') === null) localStorage.setItem('mahjong5.wins', '10')
  })
  await page.goto(origin + production)
  await waitStatus(page)
  await page.setViewportSize({ width: 375, height: 630 })
  await context.setOffline(true)
  await page.reload()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.click('#open-challenge')
  assert.deepEqual(await page.locator('#challenge-goals button').allTextContents(),
    ['1 翻以上', '2 翻以上', '3 翻以上', '満貫以上', '跳満以上', '倍満以上', '役満'])
  assert.equal(await page.locator('#challenge-draw-limit').textContent(), '5 回')
  await page.click('#back')
  assert.equal(await page.locator(':focus').getAttribute('id'), 'open-challenge')
  await page.keyboard.press('Enter')
  const yakuman = page.getByRole('button', { name: '役満', exact: true })
  await yakuman.focus()
  await page.keyboard.press('Enter')
  assert.equal(await page.locator('#challenge-goal').textContent(), '役満を狙え！')
  await assertPlayFits(page)

  for (const id of [20, 24, 28, 32]) await page.locator(`#hand button[data-id="${id}"]`).press('Enter')
  assert.equal(await page.locator('#remaining').textContent(), '0')
  assert.match(await page.locator('#status').textContent(), /和了可能 ・ 2 翻/)
  await assertPlayFits(page, '#accept-win')
  assert.equal(await page.locator('#win-cut-in').isVisible(), false)
  assert.equal(await page.locator('#wins').textContent(), '10')
  await page.locator('#hand button[data-id="17"]').press('Enter')
  assert.equal(await page.locator('#status').textContent(), '流局 ・ 聴牌')
  await assertPlayFits(page, '#again')
  assert.equal(await page.locator('#waits').isVisible(), true)
  assert.equal(await page.locator('#accept-win').isVisible(), false)
  await page.locator('#again').press('Enter')
  assert.equal(await page.locator('#challenge-goal').textContent(), '役満を狙え！')
  for (const id of [20, 24, 28, 32]) await page.locator(`#hand button[data-id="${id}"]`).press('Enter')
  await page.locator('#accept-win').press('Enter')
  assert.match(await page.locator('#result').textContent(), /目標未達成/)
  await assertPlayFits(page, '#again')
  assert.equal(await page.locator('#wins').textContent(), '11')
  assert.equal(await page.locator('#achievements').textContent(), '0')
  assert.equal(await page.locator('#win-particles span').count(), 0)
  assert.equal(await page.locator('#accept-win').isVisible(), false)

  await page.locator('#again').press('Enter')
  const tones = await page.evaluate(() => window.tones.length)
  await page.locator('#hand button[data-id="20"]').press('Enter')
  assert.match(await page.locator('#result').textContent(), /清老頭.*チャレンジ達成！/)
  await assertPlayFits(page, '#again')
  assert.equal(await page.locator('#win-cut-in-title').textContent(), 'チャレンジ達成！')
  assert.equal(await page.locator('#win-cut-in-detail').textContent(), '役満 ・ 清老頭')
  assert.equal(await page.locator('.win-cut-in-text').evaluate(element => element.getAnimations().length), 0)
  await page.waitForFunction(before => window.tones.length > before + 2, tones)
  assert.equal(await page.locator('#wins').textContent(), '12')
  assert.equal(await page.locator('#achievements').textContent(), '1')
  await page.locator('#again').press('Enter')
  await page.click('#back')
  assert.equal(await yakuman.evaluate(button => button === document.activeElement), true)
  await page.click('#back')
  await page.reload()
  assert.equal(await page.locator('#wins').textContent(), '12')
  assert.equal(await page.locator('#achievements').textContent(), '1')
}))

for (const [viewport, goal, particles] of [
  [{ width: 1280, height: 800 }, 'win', 28],
  [{ width: 375, height: 630 }, 'yakuman', 84],
]) {
  test(`初回ツモで達成し、同じ目標を再プレイできる（${viewport.width}px）`, () => fresh(async (context, page) => {
    await useWalls(context, [[4, 8, 12, 16, 17], [0, 1, 2, 32, 33]])
    await page.goto(origin + production)
    await page.click('#open-challenge')
    const selected = page.locator(`button[data-goal="${goal}"]`)
    await selected.click()
    const goalLabel = await page.locator('#challenge-goal').textContent()

    for (const [index, yaku] of ['天和', '天和 ・ 清老頭'].entries()) {
      const count = String(index + 1)
      assert.equal(await page.locator('#challenge-goal').textContent(), goalLabel)
      assert.match(await page.locator('#result').textContent(), new RegExp(`${yaku}.*チャレンジ達成！`))
      assert.equal(await page.locator('#win-cut-in').getAttribute('data-achieved'), goal)
      assert.equal(await page.locator('#win-cut-in-title').textContent(), 'チャレンジ達成！')
      assert.equal(await page.locator('#win-cut-in-detail').textContent(), `役満 ・ ${yaku}`)
      assert.equal(await page.locator('#win-particles span').count(), particles)
      assert.equal(await page.locator('#wins').textContent(), count)
      assert.equal(await page.locator('#achievements').textContent(), count)
      await assertPlayFits(page, '#again')
      await page.waitForFunction(count => window.tones.filter(pitch => Math.abs(pitch - 783.99) < .01).length >= count, index + 1)
      if (index === 0) await page.click('#again')
    }

    await page.click('#back')
    assert.equal(await selected.evaluate(button => button === document.activeElement), true)
    await page.click('#back')
    await page.reload()
    assert.equal(await page.locator('#wins').textContent(), '2')
    assert.equal(await page.locator('#achievements').textContent(), '2')
  }, { viewport }))
}

test('和了カットインを読み取れる時間表示し、連続達成でも前局の演出を残さない', () => fresh(async (context, page) => {
  const oneHan = [0, 4, 8, 16, 20, 17]
  const mangan = [0, 1, 4, 8, 20, 2]
  const yakuman = [0, 1, 2, 32, 20, 33]
  await useWalls(context, [oneHan, oneHan, oneHan, mangan, yakuman])
  await page.setViewportSize({ width: 375, height: 630 })
  await page.goto(origin + preview)
  const cutIn = page.locator('#win-cut-in')
  const draw = page.locator('#hand button.drawn')
  const particles = page.locator('#win-particles span')
  const again = page.locator('#again')

  async function checkCutIn(title, detail, achieved) {
    assert.equal(await page.locator('#win-cut-in-title').textContent(), title)
    assert.equal(await page.locator('#win-cut-in-detail').textContent(), detail)
    assert.equal(await cutIn.evaluate(element => element.hasAttribute('data-achieved')), achieved)
    const visibility = await cutIn.evaluate(element => {
      const heading = element.querySelector('#win-cut-in-title')
      const detail = element.querySelector('#win-cut-in-detail')
      const text = element.querySelector('.win-cut-in-text')
      const animation = text.getAnimations()[0]
      const { duration, delay } = animation.effect.getTiming()
      const fullOpacity = animation.effect.getKeyframes().filter(frame => Number(frame.opacity) === 1)
      const { left, right, top, bottom } = heading.getBoundingClientRect()
      return {
        duration, delay, offsets: fullOpacity.map(frame => frame.computedOffset),
        fits: left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight,
        primary: parseFloat(getComputedStyle(heading).fontSize) > parseFloat(getComputedStyle(detail).fontSize),
      }
    })
    assert.deepEqual(visibility, { duration: 2500, delay: visibility.delay, offsets: [.12, .88], fits: true, primary: true })
    assert.ok(visibility.delay >= 0 && visibility.delay < 300)
    await assertPlayFits(page, '#again')
  }

  await page.click('#play')
  await draw.click()
  await checkCutIn('ツモ！', '1 翻', false)
  assert.equal(await particles.count(), 12)
  await page.click('#back')
  assert.equal(await cutIn.isHidden(), true)
  assert.equal(await particles.count(), 0)

  await page.click('#open-challenge')
  await page.getByRole('button', { name: '役満', exact: true }).click()
  await draw.click()
  assert.equal(await cutIn.isHidden(), true)
  await page.click('#accept-win')
  await checkCutIn('ツモ！', '1 翻 ・ 目標未達成', false)
  assert.equal(await particles.count(), 6)
  await page.click('#back')
  assert.equal(await cutIn.isHidden(), true)
  assert.equal(await particles.count(), 0)
  assert.equal(await page.locator('#challenge').isVisible(), true)

  await page.getByRole('button', { name: '1 翻以上', exact: true }).click()
  for (const [detail, stage] of [['1 翻', '1'], ['満貫 ・ 5 翻', 'mangan'], ['役満 ・ 清老頭', 'chinroutou']]) {
    await draw.click()
    await checkCutIn('チャレンジ達成！', detail, true)
    assert.equal(await cutIn.getAttribute('data-stage'), stage)
    assert.equal(await particles.count(), 28)
    assert.deepEqual(await particles.first().evaluate(piece => {
      const animation = piece.getAnimations()[0]
      const { delay, duration } = animation.effect.getTiming()
      return { name: animation.animationName, short: delay + duration < 1200, text: piece.textContent }
    }), { name: 'challenge-confetti', short: true, text: '' })
    if (stage !== 'chinroutou') {
      await again.click()
      assert.equal(await cutIn.isHidden(), true)
      assert.equal(await particles.count(), 0)
    }
  }
  await cutIn.waitFor({ state: 'hidden', timeout: 3500 })
  assert.equal(await particles.count(), 0)
}))

test('各目標で開始・再プレイでき、狭い画面でも難易度順に並ぶ', () => fresh(async (context, page) => {
  const goals = ['1 翻以上', '2 翻以上', '3 翻以上', '満貫以上', '跳満以上', '倍満以上', '役満']
  const oneHan = [0, 4, 8, 16, 20, 17]
  const yakuman = [0, 1, 2, 32, 20, 33]
  const twoHan = [4, 8, 12, 16, 20, 17, 24]
  await useWalls(context, goals.flatMap(goal => [goal === '1 翻以上' ? oneHan : yakuman, twoHan]))
  await page.addInitScript(() => localStorage.setItem('mahjong5.drawLimit', '10'))
  await page.goto(origin + production)
  for (const [width, height] of [[320, 640], [375, 630], [768, 1024], [1280, 800]]) {
    await page.setViewportSize({ width, height })
    await page.click('#open-challenge')
    assert.equal(await page.locator('#challenge-draw-limit').textContent(), '10 回')
    assert.ok(await page.evaluate(() =>
      document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight))
    await page.click('#back')
  }
  await page.setViewportSize({ width: 320, height: 640 })
  await page.click('#open-challenge')
  const buttons = await page.locator('#challenge-goals button').all()
  assert.equal(buttons.length, goals.length)
  const boxes = await Promise.all(buttons.map(button => button.boundingBox()))
  for (const index of [0, 2, 4]) {
    assert.equal(boxes[index].y, boxes[index + 1].y)
    assert.equal(boxes[index].width, boxes[index + 1].width)
    if (index > 0) assert.ok(boxes[index].y > boxes[index - 1].y)
    assert.ok(boxes[index].x < boxes[index + 1].x)
  }
  assert.ok(boxes[6].y > boxes[5].y)
  assert.equal(boxes[6].x, boxes[0].x)
  assert.equal(boxes[6].x + boxes[6].width, boxes[1].x + boxes[1].width)
  assert.ok(boxes.every(({ height }) => height >= 44))
  for (const goal of goals) {
    const prompt = `${goal}を狙え！`
    await page.getByRole('button', { name: goal, exact: true }).click()
    assert.equal(await page.locator('#remaining').textContent(), '9')
    assert.equal(await page.locator('#challenge-goal').textContent(), prompt)
    await page.locator('#hand button[data-id="20"]').click()
    assert.match(await page.locator('#result').textContent(), /チャレンジ達成！/)
    if (goal === '1 翻以上') assert.match(await page.locator('#result').textContent(), /1 翻/)
    assert.equal(await page.locator('#accept-win').isVisible(), false)
    await page.click('#again')
    assert.equal(await page.locator('#challenge-goal').textContent(), prompt)
    assert.equal(await page.locator('#hand .tile').last().getAttribute('data-id'), '20')
    if (goal === '3 翻以上') {
      await page.locator('#hand button[data-id="20"]').click()
      assert.equal(await page.locator('#accept-win').isVisible(), true)
      await page.locator('#hand button[data-id="17"]').click()
      assert.equal(await page.locator('#accept-win').isVisible(), false)
    }
    await page.click('#back')
    assert.equal(await page.locator('#challenge-goals :focus').textContent(), goal)
  }
  await page.click('#back')
  assert.equal(await page.locator('#wins').textContent(), '7')
  assert.equal(await page.locator('#achievements').textContent(), '7')
  await page.goto(origin + preview)
  assert.equal(await page.locator('#achievements').textContent(), '0')
}))

test('戻るで一つ前の画面を開き、和了候補の途中終了を記録しない', () => fresh(async (context, page) => {
  await useWalls(context, Array.from({ length: 3 }, () => [4, 8, 12, 16, 20, 17]))
  await page.setViewportSize({ width: 375, height: 630 })
  await page.goto(origin + preview)
  const back = page.getByRole('button', { name: '戻る', exact: true })
  assert.equal(await page.locator('#back').isHidden(), true)
  await page.locator('#open-challenge').press('Enter')
  assert.equal(await page.locator(':focus').textContent(), '1 翻以上')
  const header = await Promise.all([back, page.getByRole('heading', { name: 'Mahjong5' }), page.locator('#open-settings')]
    .map(element => element.boundingBox()))
  const [backBox, titleBox, settingsBox] = header
  assert.ok(backBox.width >= 44 && backBox.height >= 44)
  assert.ok(backBox.x + backBox.width <= titleBox.x && titleBox.x + titleBox.width <= settingsBox.x)
  assert.ok(header.every(box => box.x >= 0 && box.x + box.width <= 375 && box.y >= 0 && box.y + box.height <= 630))

  await page.getByRole('button', { name: '3 翻以上', exact: true }).press('Enter')
  assert.equal(await page.locator('#hand :focus').count(), 1)
  await page.locator('#hand button.drawn').press('Enter')
  assert.equal(await page.locator('#accept-win').isVisible(), true)
  await assertPlayFits(page, '#accept-win')
  await back.press('Enter')
  assert.equal(await page.locator('#challenge-goals :focus').textContent(), '3 翻以上')
  for (const selector of ['#home', '#game', '#accept-win', '#win-cut-in']) assert.equal(await page.locator(selector).isHidden(), true)
  assert.equal(await page.locator('#hand .tile, #discards .tile, .flight').count(), 0)

  await page.locator('#open-settings').press('Enter')
  await page.locator('#draw-limit input[value="10"]').check()
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#challenge-draw-limit').textContent(), '10 回')
  await page.getByRole('button', { name: '2 翻以上', exact: true }).press('Enter')
  assert.equal(await page.locator('#challenge-goal').textContent(), '2 翻以上を狙え！')
  assert.equal(await page.locator('#remaining').textContent(), '9')
  await back.press('Enter')
  assert.equal(await page.locator('#challenge-goals :focus').textContent(), '2 翻以上')
  await back.press('Enter')
  assert.equal(await page.locator('#open-challenge:focus').count(), 1)
  assert.equal(await page.locator('#back').isHidden(), true)
  assert.equal(await page.locator('#wins').textContent(), '0')
  assert.equal(await page.locator('#achievements').textContent(), '0')
  assert.deepEqual(await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]), [375, 630])

  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: '2 翻以上', exact: true }).press('Enter')
  await page.locator('#hand button.drawn').press('Enter')
  assert.equal(await page.locator('#win-cut-in[data-achieved]').isVisible(), true)
  await back.press('Enter')
  assert.equal(await page.locator('#win-cut-in').isHidden(), true)
  assert.equal(await page.locator('#win-particles span').count(), 0)
  await back.press('Enter')
  assert.equal(await page.locator('#wins').textContent(), '1')
  assert.equal(await page.locator('#achievements').textContent(), '1')
}))

test('未プレイからオフラインで再起動し、ゲーム機能を利用できる', () => fresh(async (context, page) => {
  await useWalls(context, [[0, 4, 8, 12, 16, 13]])
  await page.goto(origin + production)
  await waitStatus(page)
  assert.equal(await page.locator('#discards .tile').count(), 0)
  assert.equal(await page.locator('#hand .tile').count(), 0)
  await page.close()
  await context.setOffline(true)
  page = await context.newPage()
  await page.goto(origin + production)
  await waitStatus(page)

  await page.click('#open-settings')
  for (const [label, suit] of [['筒子', 'pin'], ['索子', 'sou'], ['萬子', 'man'], ['索子', 'sou']]) {
    await page.getByLabel(label).check()
    assert.match(await page.locator('#home-tiles img').first().getAttribute('src'), new RegExp(`/assets/${suit}`))
  }
  await page.locator('#draw-limit input[value="5"]').check()
  await page.locator('#sound').getByLabel('OFF', { exact: true }).check()
  await page.locator('#sound').getByLabel('ON', { exact: true }).check()
  await page.getByRole('button', { name: '閉じる' }).click()
  const tonesBefore = await page.evaluate(() => window.tones.length)
  await page.click('#play')
  assert.ok(await page.evaluate(before => window.tones[before] === 620, tonesBefore))
  await page.locator('#hand .drawn').click()
  assert.equal(await page.locator('#discards .tile').count(), 1)
  assert.equal(await page.locator('#status').textContent(), 'ツモ！')
  assert.equal(await page.locator('#win-particles span').count(), 12)
  assert.ok(await page.evaluate(() => window.tones.length) > tonesBefore)
  assert.equal(await page.locator('#wins').textContent(), '1')
  await page.reload()
  assert.equal(await page.locator('#wins').textContent(), '1')
  assert.ok(await page.locator('#game').isHidden())
  await page.click('#play')
  assert.equal(await page.locator('#remaining').textContent(), '4')
  assert.match(await page.locator('#hand img').first().getAttribute('src'), /\/assets\/sou/)
}))

for (const [label, base] of [['本番', production], ['PR プレビュー', preview]]) {
  test(`${label}で全 34 種類の牌画像、権利文書、アイコンをオフラインで利用できる`, () => fresh(async (context, page) => {
    const output = base === production ? original : previewFiles
    const tiles = [...output.keys()].filter(path => path.startsWith('assets/') && path.endsWith('.svg'))
    const names = [['man', 9], ['pin', 9], ['sou', 9], ['ji', 7]]
      .flatMap(([prefix, count]) => Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`))
    assert.deepEqual(tiles.map(path => path.split('/').at(-1).split('-')[0]).sort(), names.sort())

    await page.goto(origin + base)
    await waitStatus(page)
    await page.close()
    await context.setOffline(true)
    page = await context.newPage()
    await page.goto(origin + base)
    await waitStatus(page)
    await page.click('#open-settings')
    assert.equal(await page.locator('#build-version').innerText(),
      base === production ? 'バージョン abcdef0' : 'バージョン 0123456\nTEST · PR #12')
    await page.keyboard.press('Escape')

    await page.evaluate(async paths => {
      await Promise.all(paths.map(async path => {
        const cached = await caches.match(path)
        if (!cached?.ok) throw new Error(`Tile missing from Cache Storage: ${path}`)
        const image = new Image()
        image.src = path
        await image.decode()
      }))
    }, tiles.map(path => base + path))

    const links = await page.locator('link[rel="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]')
      .evaluateAll(elements => elements.map(link => link.getAttribute('href')))
    assert.deepEqual(links, ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png', 'manifest.webmanifest'].map(path => base + path))
    const manifestUrl = origin + base + 'manifest.webmanifest'
    const manifest = await page.evaluate(async url => (await fetch(url)).json(), manifestUrl)
    assert.equal(new URL(manifest.start_url, manifestUrl).href, origin + base)
    assert.equal(new URL(manifest.scope, manifestUrl).href, origin + base)
    assert.equal(manifest.display, 'standalone')
    assert.deepEqual(manifest.icons.map(({ src, sizes, purpose }) => [src, sizes, purpose ?? 'any']), [
      ['icon-192.png', '192x192', 'any'],
      ['icon-512.png', '512x512', 'any'],
      ['icon-maskable-512.png', '512x512', 'maskable'],
    ])
    const images = await page.evaluate(async paths => Promise.all(paths.map(async path => {
      if (!(await caches.match(path))?.ok) throw new Error(`Image missing from Cache Storage: ${path}`)
      const image = new Image()
      image.src = path
      await image.decode()
      return [image.naturalWidth, image.naturalHeight]
    })), [...links.slice(0, 3), base + 'ogp.png', ...manifest.icons.map(icon => base + icon.src)])
    assert.ok([16, 32].includes(images[0][0]))
    assert.deepEqual(images.slice(2), [[180, 180], [1200, 630], [192, 192], [512, 512], [512, 512]])

    const notices = new Map([
      ['NOTICE.md', 'docs/NOTICE.md'],
      ['ARPHICPL.TXT', 'docs/licenses/ARPHICPL.TXT'],
      ['CC0-1.0.txt', 'docs/licenses/CC0-1.0.txt'],
      ['web-common-LICENSE.txt', 'node_modules/@akiplaylab/web-common/LICENSE'],
    ])
    const notice = output.get('NOTICE.md')
    assert.match(notice, /\]\(ARPHICPL\.TXT\)/)
    assert.match(notice, /\]\(CC0-1\.0\.txt\)/)
    for (const [file, sourcePath] of notices) {
      const source = await readFile(new URL(`../${sourcePath}`, import.meta.url))
      const expected = file === 'NOTICE.md'
        ? Buffer.from(source.toString('utf8').replaceAll('](licenses/', ']('))
        : source
      assert.deepEqual(Buffer.from(output.get(file)), expected)
      const content = await page.evaluate(async path => {
        const response = await fetch(path)
        if (!response.ok) throw new Error(`Notice is unavailable offline: ${path}`)
        return Array.from(new Uint8Array(await response.arrayBuffer()))
      }, base + file)
      assert.deepEqual(Buffer.from(content), expected)
    }
  }))
}

test('PC 幅とスマートフォン幅で流局表示、待ち牌の変更、消音と再プレイが機能する', () => fresh(async (context, page) => {
  const tenpai = [4, 8, 20, 21, 24, 25, 28, 29, 32]
  const noten = [0, 4, 16, 24, 32, 33, 28, 29, 20]
  await useWalls(context, [tenpai, noten, tenpai])
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(origin + preview)
  await page.click('#play')
  assert.equal(await page.locator('#remaining').textContent(), '4')

  const finish = async expected => {
    const drawn = page.locator('#hand button.drawn')
    for (let i = 0; i < 4; i++) await drawn.click()
    assert.equal(await page.locator('#remaining').textContent(), '0')
    assert.ok(await drawn.isEnabled())
    assert.equal(await page.locator('#status').textContent(), '')
    await drawn.click()
    assert.equal(await page.locator('#status').textContent(), expected)
    assert.equal(await page.locator('#hand .tile').count(), 4)
    assert.equal(await page.locator('#discards .tile').count(), 5)
    assert.equal(await page.locator('#wins').textContent(), '0')
    assert.equal(await page.locator('#win-cut-in:not([hidden])').count(), 0)
    assert.ok(await page.locator('#again').isEnabled())
  }

  await finish('流局 ・ 聴牌')
  const waitTiles = page.locator('#wait-tiles .tile')
  const handTile = page.locator('#hand .tile').first()
  assert.notEqual(await handTile.evaluate(tile => getComputedStyle(tile).boxShadow), 'none')
  assert.deepEqual(await waitTiles.evaluateAll(tiles => tiles.map(tile => tile.getAttribute('aria-label'))), ['一萬', '四萬'])
  assert.deepEqual(await page.evaluate(() => window.tones.slice(-2).map(Math.round)), [440, 330])
  const tonesBefore = await page.evaluate(() => window.tones.length)
  await page.click('#open-settings')
  await page.getByLabel('筒子').check()
  assert.deepEqual(await waitTiles.evaluateAll(tiles => tiles.map(tile => tile.getAttribute('aria-label'))), ['一筒', '四筒'])
  assert.match(await waitTiles.last().locator('img').getAttribute('src'), /\/assets\/pin4-/)
  assert.equal(await page.evaluate(() => window.tones.length), tonesBefore)
  await page.locator('#sound').getByLabel('OFF', { exact: true }).check()
  await page.getByRole('button', { name: '閉じる' }).click()

  await page.setViewportSize({ width: 375, height: 812 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.click('#again')
  assert.equal(await page.locator('#status').textContent(), '')
  assert.equal(await waitTiles.count(), 0)
  await finish('流局 ・ 不聴')
  assert.ok(await page.locator('#waits').isHidden())
  assert.equal(await handTile.evaluate(tile => getComputedStyle(tile).boxShadow), 'none')
  await page.click('#again')
  await finish('流局 ・ 聴牌')
  assert.equal(await waitTiles.count(), 2)
  assert.equal(await page.locator('.flight').count(), 0)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375)
  assert.equal(await page.evaluate(() => window.tones.length), tonesBefore)
}))

test('スマートフォン・タブレット・PC の設定でツモ上限を選択して保存できる', () => fresh(async () => {
  for (const [width, height, hasTouch] of [[320, 568, true], [390, 844, true], [667, 320, true], [768, 1024, true], [1440, 900, false]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch })
    try {
      const page = await context.newPage()
      await page.goto(origin + production)
      const settings = page.locator('#open-settings')
      await (hasTouch ? settings.tap() : settings.press('Enter'))
      const maxDraws = page.getByRole('group', { name: '最大ツモ回数' })
      assert.deepEqual(await page.locator('#game-settings .settings-field > legend').allTextContents(),
        ['手牌の枚数', '最大ツモ回数', '牌の種類', '効果音', 'アクセス解析', '実験的な機能'])
      const sizes = page.getByRole('group', { name: '手牌の枚数' })
      const five = sizes.getByRole('radio', { name: '5 枚', exact: true })
      const eight = sizes.getByRole('radio', { name: '8 枚', exact: true })
      assert.equal(await sizes.getByRole('radio').count(), 2)
      assert.ok(await five.isChecked())
      const [first, second] = await Promise.all([five.boundingBox(), eight.boundingBox()])
      assert.ok(first.x + first.width < second.x && first.y === second.y)
      const close = page.getByRole('button', { name: '閉じる' })
      const dialog = page.getByRole('dialog', { name: '設定' })
      assert.ok(await close.evaluate(button => button.offsetWidth >= 44 && button.offsetHeight >= 44))
      assert.ok(await dialog.evaluate(element => element.scrollWidth === element.clientWidth))
      if (height === 320) {
        assert.ok(await dialog.evaluate(element => element.scrollHeight > element.clientHeight))
      }
      assert.ok(await page.locator('#game-settings .settings-options label').evaluateAll(labels =>
        labels.every(label => label.offsetHeight >= 44 && label.scrollWidth <= label.clientWidth)))
      const columns = await page.locator('#game-settings .settings-options-grid').evaluateAll(groups =>
        groups.map(group => [...group.querySelectorAll('label')].map(label => {
          const { left, width } = label.getBoundingClientRect()
          return { left, width }
        })))
      const [handColumns, suitColumns, soundColumns, analyticsColumns, experimentalColumns] = columns
      assert.equal(suitColumns.length, 3)
      assert.deepEqual(handColumns, suitColumns.slice(0, 2))
      assert.deepEqual(soundColumns, suitColumns.slice(0, 2))
      assert.deepEqual(analyticsColumns, soundColumns)
      assert.deepEqual(experimentalColumns, soundColumns)
      assert.deepEqual(await dialog.locator('.settings-analytics, .settings-footer').evaluateAll(sections =>
        sections.map(section => getComputedStyle(section).borderTop)),
      ['1px solid rgb(203, 210, 205)', '1px solid rgb(203, 210, 205)'])
      assert.ok(suitColumns.every(({ width }) => Math.abs(width - suitColumns[0].width) < .05))
      for (const [previous, next] of [[suitColumns[0], suitColumns[1]], [suitColumns[1], suitColumns[2]]]) {
        assert.ok(Math.abs(next.left - (previous.left + previous.width) - 4) < .05)
      }
      const options = ['5 回', '10 回', '15 回', '20 回', '最後まで']
      assert.equal(await maxDraws.getByRole('radio').count(), options.length)
      const drawOption = name => maxDraws.getByRole('radio', { name, exact: true })
      assert.ok(await drawOption('5 回').isChecked())
      const palette = radio => radio.evaluate(input => {
        const { backgroundColor, color, borderTopColor, fontWeight } = getComputedStyle(input.parentElement)
        return [backgroundColor, color, borderTopColor, fontWeight]
      })
      assert.deepEqual(await palette(drawOption('5 回')),
        ['rgb(229, 239, 232)', 'rgb(1, 73, 28)', 'rgb(86, 134, 106)', '650'])
      assert.deepEqual(await palette(drawOption('10 回')),
        ['rgb(255, 255, 255)', 'rgb(34, 42, 37)', 'rgb(203, 210, 205)', '400'])
      assert.ok(await close.evaluate(button => button === document.activeElement))
      await page.keyboard.press('Tab')
      assert.ok(await five.evaluate(input => input === document.activeElement &&
        getComputedStyle(input.parentElement).outlineStyle === 'solid'))
      for (const name of options) {
        const radio = drawOption(name)
        await (hasTouch ? radio.tap() : radio.check())
        assert.ok(await radio.isChecked())
      }
      await drawOption('15 回').check()
      await five.press('ArrowRight')
      assert.ok(await eight.isChecked())
      assert.ok(await drawOption('5 回').isChecked())
      await page.keyboard.press('Escape')
      assert.equal(await page.evaluate(() => document.activeElement.id), 'open-settings')
      await page.reload()
      assert.equal(await page.locator('#play').textContent(), '8 枚で遊ぶ')
      await settings.click()
      assert.ok(await eight.isChecked())
      await eight.press('ArrowLeft')
      assert.ok(await drawOption('15 回').isChecked())
      const footer = dialog.locator('.settings-footer')
      assert.deepEqual(await footer.locator(':scope > *').evaluateAll(items =>
        items.map(item => item.id || item.textContent)), [
        'experimental-features-field', 'offline', 'open-records', 'プライバシーポリシー', 'ライセンス', 'build-version',
      ])
      assert.equal(await footer.getByRole('link', { name: 'ライセンス' }).getAttribute('href'), './NOTICE.md')
      assert.equal(await dialog.getByText('その他', { exact: true }).count(), 0)
      const entry = footer.getByRole('button', { name: 'プレイ記録' })
      assert.ok(await footer.locator('button#open-records, a').evaluateAll(items => {
        const link = getComputedStyle(items[1])
        return items.every(item => {
          const style = getComputedStyle(item)
          return item.offsetHeight >= 44 && style.fontSize === link.fontSize && style.color === link.color
        })
      }))
      await entry.click()
      const panel = page.getByRole('dialog', { name: 'プレイ記録' })
      assert.ok(await panel.isVisible())
      assert.ok(await panel.evaluate(element => element.scrollWidth === element.clientWidth))
      assert.equal(await panel.locator('#wins').innerText(), '0')
      assert.equal(await panel.locator('#achievements').innerText(), '0')
      const back = panel.getByRole('button', { name: '戻る' })
      assert.equal(await back.locator('path').getAttribute('d'), await page.locator('#back path').getAttribute('d'))
      const size = button => button.evaluate(element => [element.offsetWidth, element.offsetHeight])
      assert.deepEqual(await size(back), await size(close))
      await back.click()
      assert.ok(await entry.evaluate(button => button === document.activeElement))
    } finally {
      await context.close()
    }
  }
}))

test('旧字牌設定にかかわらず40枚で開始し、保存済みの設定と和了回数を維持する', () => fresh(async (context, page) => {
  await context.addInitScript(() => { Math.random = () => .999 })
  await page.goto(origin + production)
  await page.click('#play')
  assert.equal(await page.locator('#remaining').textContent(), '4')
  for (const [saved, honorTiles, remaining] of [
    ['5', 'none', '4'], ['10', 'none', '9'], ['15', 'chun', '14'], ['20', 'chun', '19'],
    ['32', 'invalid', '35'], ['32', 'none', '35'], ['all', 'chun', '35'], ['invalid', 'invalid', '4'],
  ]) {
    await page.evaluate(([saved, honorTiles]) => {
      localStorage.setItem('mahjong5.wins', '23')
      localStorage.setItem('mahjong5.tileSuit', 'pin')
      localStorage.setItem('mahjong5.sound', 'off')
      localStorage.setItem('mahjong5.drawLimit', saved)
      localStorage.setItem('mahjong5.honorTiles', honorTiles)
      localStorage.setItem('mahjong5.handSize', '14')
    }, [saved, honorTiles])
    await page.reload()
    assert.equal(await page.locator('#wins').textContent(), '23')
    assert.equal(await page.locator('#play').textContent(), '5 枚で遊ぶ')
    assert.deepEqual(await page.locator('#home-tiles .tile').evaluateAll(tiles =>
      tiles.map(tile => tile.getAttribute('aria-label'))), ['三筒', '四筒', '五筒', '中', '中'])
    await page.click('#open-settings')
    assert.equal(await page.locator('#settings').getByText('字牌', { exact: true }).count(), 0)
    assert.ok(await page.getByLabel('筒子', { exact: true }).isChecked())
    assert.ok(await page.locator('#sound').getByLabel('OFF', { exact: true }).isChecked())
    const limitLabel = saved === '32' || saved === 'all' ? '最後まで' : `${saved === 'invalid' ? 5 : saved} 回`
    assert.equal(await page.locator('#draw-limit label:has(:checked)').textContent(), limitLabel)
    await page.keyboard.press('Escape')
    await page.click('#play')
    assert.equal(await page.locator('#remaining').textContent(), remaining)
    assert.equal(await page.evaluate(() => localStorage.getItem('mahjong5.drawLimit')), saved)
  }
}))

test('PR プレビューをオフラインで開き、8 枚の初期値 5 回と保存値 10 回で遊んでから 5 枚に戻せる', () => fresh(async (context, page) => {
  const hand = [0, 1, 4, 8, 12, 16, 20]
  const wall = [...hand, 32, 28, 36, 33, 29, 37, 34, 30, 38, 35]
  await useWalls(context, [wall, wall, [...hand, 24], [4, 8, 12, 36, 37]])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto(origin + preview)
  await waitStatus(page)
  await page.click('#open-settings')
  assert.equal(await page.locator('#draw-limit input:checked').inputValue(), '5')
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    const prefix = 'mahjong5.test.pr-12.'
    localStorage.setItem(prefix + 'drawLimit', '32')
    localStorage.setItem(prefix + 'wins', '19')
    localStorage.setItem(prefix + 'challengeAchievements', '7')
  })
  await page.reload()
  await waitStatus(page)
  await context.setOffline(true)
  assert.equal(await page.locator('#play').textContent(), '5 枚で遊ぶ')
  await selectHandSize(page, 8)
  await page.close()
  page = await context.newPage()
  await page.setViewportSize({ width: 375, height: 812 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(origin + preview)
  const limit = page.locator('#draw-limit')
  const drawn = page.locator('#hand button.drawn')
  assert.equal(await page.locator('#play').textContent(), '8 枚で遊ぶ')
  assert.equal(await page.locator('#home-tiles .tile').count(), 8)
  assert.deepEqual(await page.evaluate(() => [
    localStorage.getItem('mahjong5.test.pr-12.handSize'),
    localStorage.getItem('mahjong5.handSize'),
  ]), ['8', null])
  assert.ok(await page.locator('#open-challenge').isVisible())
  assert.equal(await page.locator('#wins').textContent(), '0')
  assert.equal(await page.locator('#achievements').textContent(), '0')
  await page.click('#open-yaku')
  assert.ok(await page.getByRole('heading', { name: '一盃口' }).isVisible())
  assert.equal(await page.locator('#yaku-groups article').first().locator('.tile').count(), 8)
  await page.keyboard.press('Escape')

  await page.click('#play')
  assert.equal(await page.locator('#remaining').textContent(), '4')
  assert.equal(await page.locator('#hand button').count(), 8)
  for (const [width, height] of [[1280, 800], [768, 1024], [375, 812]]) {
    await page.setViewportSize({ width, height })
    const boxes = await page.locator('#hand button').evaluateAll(tiles => tiles.map(tile => {
      const { left, right, top, bottom } = tile.getBoundingClientRect()
      return { left, right, top, bottom }
    }))
    assert.ok(boxes.every(({ left, right, top, bottom }, index) =>
      left >= (boxes[index - 1]?.right ?? 0) && right <= width && top >= 0 && bottom <= height))
    assert.ok(boxes[7].left - boxes[6].right > boxes[1].left - boxes[0].right)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
  }
  for (let i = 0; i < 5; i++) await drawn.click()
  assert.equal(await page.locator('#status').textContent(), '流局 ・ 聴牌')
  assert.equal(await page.locator('#discards .tile').count(), 5)
  assert.deepEqual(await page.locator('#wait-tiles .tile').evaluateAll(tiles => tiles.map(tile => tile.dataset.rank)),
    ['1', '4', '7'])
  const again = await page.locator('#again').boundingBox()
  assert.ok(again && again.y >= 0 && again.y + again.height <= 812)
  await page.click('#back')
  await page.click('#open-settings')
  assert.equal(await limit.locator('input:checked').inputValue(), '5')
  await limit.locator('input[value="10"]').check()
  await page.keyboard.press('Escape')
  await page.click('#play')
  assert.equal(await page.locator('#remaining').textContent(), '9')
  for (let i = 0; i < 10; i++) await drawn.click()
  await page.click('#again')
  assert.equal(await page.locator('#status').textContent(), 'ツモ！')
  assert.equal(await page.locator('#hand .win-meld').count(), 6)
  assert.equal(await page.locator('#hand .win-pair').count(), 2)
  assert.equal(await page.locator('#result-detail').textContent(), '天和')
  await page.click('#back')
  await selectHandSize(page, 5)
  assert.equal(await page.locator('#wins').textContent(), '19')
  assert.equal(await page.locator('#achievements').textContent(), '7')
  await page.click('#open-yaku')
  assert.equal(await page.getByRole('heading', { name: '一盃口' }).count(), 0)
  await page.keyboard.press('Escape')
  await page.click('#open-challenge')
  assert.equal(await page.locator('#challenge-draw-limit').textContent(), '最後まで（36 回）')
  await page.click('#back')
  await page.click('#play')
  assert.equal(await page.locator('#hand .tile').count(), 5)
  await page.click('#back')
  assert.equal(await page.locator('#wins').textContent(), '20')
  await page.reload()
  assert.equal(await page.locator('#play').textContent(), '5 枚で遊ぶ')
  await selectHandSize(page, 8)
  assert.equal(await page.locator('#wins').textContent(), '1')
  assert.equal(await page.locator('#achievements').textContent(), '0')
  await page.click('#open-settings')
  assert.equal(await limit.locator('input:checked').inputValue(), '10')
}))

test('8 枚チャレンジの全目標、最後のツモでの選択、累計の復元をオフラインで確認する', () => fresh(async (context, page) => {
  const baiman = [0, 1, 2, 32, 33, 34, 36, 16, 37]
  const tenhou = [0, 1, 2, 32, 33, 34, 36, 37]
  const lateWin = [0, 1, 4, 8, 12, 16, 20, 32, 28, 36, 33, 24]
  await useWalls(context, [...Array(6).fill(baiman), tenhou, lateWin, lateWin, lateWin, lateWin])
  await page.setViewportSize({ width: 320, height: 640 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(origin + production)
  await waitStatus(page)
  await context.setOffline(true)
  await page.reload()

  const stats = () => Promise.all(['wins', 'achievements'].map(id =>
    page.locator(`#${id}`).textContent()))
  const drawn = page.locator('#hand button.drawn')
  const accept = page.locator('#accept-win')
  await selectHandSize(page, 8)
  await page.click('#open-challenge')
  assert.equal(await page.locator('#challenge-hand-size').textContent(), '8 枚麻雀')
  assert.equal(await page.locator('#challenge-draw-limit').textContent(), '5 回')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth === innerWidth))
  const goals = await page.locator('#challenge-goals button').all()
  assert.equal(goals.length, 7)
  for (const [index, goal] of goals.entries()) {
    await goal.click()
    assert.equal(await page.locator('#hand .tile').count(), 8)
    if (index < 6) {
      assert.equal(await page.locator('#remaining').textContent(), '4')
      await drawn.click()
    }
    assert.match(await page.locator('#result-detail').textContent(), index < 6 ? /8 翻.*チャレンジ達成/ : /天和.*チャレンジ達成/)
    assert.deepEqual(await stats(), [String(index + 1), String(index + 1)])
    await page.click('#back')
    assert.equal(await goal.evaluate(button => button === document.activeElement), true)
  }

  await page.click('#open-settings')
  assert.ok(await page.locator('#hand-size-field').isHidden())
  assert.ok(await page.locator('#hand-size-field input').first().isDisabled())
  await page.locator('#draw-limit input[value="all"]').check()
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('#challenge-draw-limit').textContent(), '最後まで（33 回）')
  const yakuman = goals.at(-1)
  await yakuman.click()
  assert.equal(await page.locator('#remaining').textContent(), '32')
  await drawn.click()
  await page.click('#back')
  assert.deepEqual(await stats(), ['7', '7'])
  await page.click('#open-settings')
  await page.locator('#draw-limit input[value="5"]').check()
  await page.keyboard.press('Escape')

  await yakuman.click()
  for (let attempt = 0; attempt < 3; attempt++) {
    assert.equal(await page.locator('#challenge-goal').textContent(), '役満を狙え！')
    assert.equal(await page.locator('#hand button').count(), 8)
    for (let draw = 0; draw < 4; draw++) await drawn.click()
    assert.equal(await page.locator('#remaining').textContent(), '0')
    assert.ok(await accept.isVisible())
    assert.deepEqual(await stats(), ['7', '7'])
    if (attempt === 0) {
      await drawn.click()
      assert.match(await page.locator('#status').textContent(), /流局/)
      assert.deepEqual(await stats(), ['7', '7'])
      await page.click('#again')
    } else if (attempt === 1) {
      await page.click('#back')
      await yakuman.click()
    } else {
      await accept.click()
      assert.match(await page.locator('#result-detail').textContent(), /目標未達成/)
      assert.deepEqual(await stats(), ['8', '7'])
    }
  }
  await page.click('#back')
  await page.click('#back')
  await page.click('#open-settings')
  await page.click('#open-records')
  assert.deepEqual(await stats(), ['8', '7'])
  await page.keyboard.press('Escape')
  await page.reload()
  assert.equal(await page.locator('#play').textContent(), '8 枚で遊ぶ')
  assert.deepEqual(await stats(), ['8', '7'])
}))

test('新規プロファイルでオフラインの40枚対局を開始し、36 ツモ後の中待ちと再プレイを確認する', () => fresh(async (context, page) => {
  const first = [4, 8, 16, 36, 37]
  const wall = [...first, ...Array.from({ length: 40 }, (_, id) => id)
    .filter(id => !first.includes(id) && id !== 12), 12]
  await useWalls(context, [wall, [4, 8, 12, 36, 37]])
  await page.setViewportSize({ width: 375, height: 812 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(origin + production)
  await waitStatus(page)
  await context.setOffline(true)
  const pair = page.locator('#home-tiles .tile').last()
  const honorTiles = page.locator('#honor-tiles-field')
  const drawn = page.locator('#hand button.drawn')
  assert.equal(await pair.getAttribute('aria-label'), '中')
  await page.click('#open-settings')
  assert.equal(await honorTiles.count(), 0)
  assert.match(await pair.locator('img').getAttribute('src'), /\/assets\/ji7-/)
  await page.locator('#draw-limit input[value="all"]').check()
  await page.keyboard.press('Escape')

  await page.click('#play')
  assert.equal(await page.locator('#remaining').textContent(), '35')
  assert.equal(await drawn.getAttribute('aria-label'), '中を捨てる')
  await drawn.click()
  await page.click('#open-settings')
  assert.equal(await honorTiles.count(), 0)
  assert.ok(await page.locator('#draw-limit input').first().isDisabled())
  assert.ok(await page.locator('#hand-size-field').isHidden())
  assert.ok(await page.locator('#hand-size-field input').first().isDisabled())
  await page.getByLabel('索子').check()
  assert.match(await page.locator('#discards img').first().getAttribute('src'), /\/assets\/ji7-/)
  assert.match(await page.locator('#hand img').first().getAttribute('src'), /\/assets\/sou2-/)
  await page.keyboard.press('Escape')
  for (let i = 1; i < 35; i++) await drawn.click()
  assert.equal(await page.locator('#remaining').textContent(), '0')
  await page.getByRole('button', { name: '五索を捨てる', exact: true }).click()
  assert.equal(await page.locator('#discards .tile').count(), 36)
  assert.equal(await page.locator('#status').textContent(), '流局 ・ 聴牌')
  assert.equal(await page.locator('#wait-tiles .tile').getAttribute('aria-label'), '中')
  assert.match(await page.locator('#wait-tiles img').getAttribute('src'), /\/assets\/ji7-/)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375)
  await page.click('#again')
  assert.equal(await page.locator('#status').textContent(), 'ツモ！')
  await page.click('#back')
  assert.equal(await page.locator('#wins').textContent(), '1')
  assert.equal(await page.evaluate(() => localStorage.getItem('mahjong5.drawLimit')), 'all')
}))

test('スマートフォン幅でオフラインの 9 翻和了を表示し、倍満の演出と消音が機能する', () => fresh(async (context, page) => {
  const wall = [0, 1, 36, 37, 16, 38]
  await useWalls(context, [wall, wall])
  await page.setViewportSize({ width: 320, height: 568 })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(origin + production)
  await waitStatus(page)
  await context.setOffline(true)

  await page.click('#play')
  await page.locator('#hand button.drawn').click()
  assert.equal(await page.locator('#status').textContent(), 'ツモ！')
  assert.equal(await page.locator('#result-title').textContent(), '倍満')
  assert.equal(await page.locator('#result-detail').textContent(), '9 翻 ・ 中 ・ 対々和 ・ 混老頭 ・ 混一色')
  assert.equal(await page.locator('#player').getAttribute('data-celebration'), 'baiman')
  assert.equal(await page.locator('#win-particles span').count(), 26)
  assert.equal(await page.evaluate(() => Math.round(window.tones.at(-1))), 2093)
  assert.equal(await page.locator('#win-cut-in-detail').textContent(), '9 翻')
  assert.ok(await page.locator('#win-cut-in').isVisible())
  assert.equal(await page.locator('#win-cut-in').getAttribute('aria-hidden'), 'true')
  await page.locator('#again').focus()
  assert.equal(await page.evaluate(() => document.activeElement.id), 'again')
  const boxes = await page.evaluate(() => {
    const hand = document.querySelector('#hand').getBoundingClientRect()
    const status = document.querySelector('.round-status').getBoundingClientRect()
    const overflow = ['#result', '#hand', '#again', '#back'].filter(selector => {
      const box = document.querySelector(selector).getBoundingClientRect()
      return box.left < 0 || box.right > innerWidth || box.top < 0 || box.bottom > innerHeight
    })
    return { overlap: status.bottom > hand.top, overflow }
  })
  assert.deepEqual(boxes, { overlap: false, overflow: [] })
  await page.click('#open-settings')
  await page.locator('#sound').getByLabel('OFF', { exact: true }).check()
  await page.keyboard.press('Escape')
  const tones = await page.evaluate(() => window.tones.length)
  assert.ok(await page.locator('#win-cut-in').isVisible())
  await page.click('#again')
  assert.ok(await page.locator('#result').isHidden())
  assert.ok(await page.locator('#win-cut-in').isHidden())
  assert.equal(await page.locator('#win-particles span').count(), 0)
  assert.equal(await page.locator('#player').getAttribute('data-celebration'), null)
  await page.locator('#hand button.drawn').click()
  assert.match(await page.locator('#result-detail').textContent(), /^9 翻/)
  assert.equal(await page.evaluate(() => window.tones.length), tones)
  assert.ok(await page.locator('#win-cut-in').isVisible())
  await page.click('#back')
  assert.ok(await page.locator('#win-cut-in').isHidden())
  assert.equal(await page.locator('#wins').textContent(), '2')
  assert.deepEqual(errors, [])
}))

const winCases = [
  { tiles: [4, 8, 12, 36, 37], han: 4, yaku: '混一色', stage: 'mangan', title: '満貫', width: 1280, height: 800 },
  { tiles: [4, 8, 32, 33, 0], han: 5, yaku: '純全帯么九 ・ 平和', stage: 'mangan', title: '満貫', width: 390, height: 844 },
  { tiles: [0, 4, 8, 36, 37], han: 6, yaku: '混全帯么九 ・ 混一色', stage: 'haneman', title: '跳満', width: 568, height: 320 },
  { tiles: [16, 17, 36, 37, 38], han: 7, yaku: '中 ・ 対々和 ・ 混一色', stage: 'haneman', title: '跳満', width: 768, height: 1024 },
  { tiles: [0, 1, 2, 36, 37], han: 8, yaku: '対々和 ・ 混老頭 ・ 混一色', stage: 'baiman', title: '倍満', width: 1280, height: 800 },
  { tiles: [0, 1, 2, 32, 33], yaku: '清老頭', stage: 'chinroutou', title: '役満', width: 320, height: 568 },
  { tiles: [8, 9, 10, 24, 25], yaku: '天和', stage: 'tenhou', title: '役満', width: 768, height: 1024, firstDraw: true },
  { tiles: [0, 1, 2, 32, 33], yaku: '天和 ・ 清老頭', stage: 'tenhou', title: '役満', width: 320, height: 568, firstDraw: true },
]

test('チャレンジ全目標の紙吹雪を固定牌で比較し、同じ跳満を通常・未達成・達成で表示する', () => fresh(async (context, page) => {
  const wall = ({ tiles }) => [...tiles.slice(0, 4), 28, tiles[4]]
  const haneman = wall(winCases[2])
  const cases = [
    [null, haneman, '6 翻', 20, 'normal'],
    ['yakuman', haneman, '6 翻 ・ 目標未達成', 6, 'missed'],
    ['haneman', haneman, '跳満 ・ 6 翻', 56, 'achieved'],
    ['win', [0, 4, 8, 16, 20, 17], '1 翻', 28],
    ['twoHan', [4, 8, 12, 16, 20, 17], '2 翻', 28],
    ['threeHan', wall(winCases[0]), '満貫 ・ 4 翻', 36],
    ['mangan', wall(winCases[0]), '満貫 ・ 4 翻', 44],
    ['baiman', wall(winCases[4]), '倍満 ・ 8 翻', 68],
    ['yakuman', wall(winCases[5]), '役満 ・ 清老頭', 84],
    ['win', wall(winCases[5]), '役満 ・ 清老頭', 28],
    ['yakuman', haneman, '6 翻 ・ 目標未達成', 0, 'reduced'],
  ]
  await useWalls(context, cases.map(([, tiles]) => tiles))
  await page.goto(origin + preview)
  const cutIn = page.locator('#win-cut-in')
  const particles = page.locator('#win-particles span')
  for (const [goal, , detail, count, variant] of cases) {
    const desktop = variant === undefined || variant === 'reduced'
    await page.setViewportSize(desktop ? { width: 1280, height: 800 } : { width: 375, height: 630 })
    await page.emulateMedia({ reducedMotion: variant === 'reduced' ? 'reduce' : 'no-preference' })
    if (goal) {
      await page.click('#open-challenge')
      await page.click(`button[data-goal="${goal}"]`)
    } else {
      await page.click('#play')
    }
    await page.locator('#hand button.drawn').press('Enter')
    const missed = variant === 'missed' || variant === 'reduced'
    if (missed) {
      assert.ok(await cutIn.isHidden())
      assert.equal(await particles.count(), 0)
      await page.click('#accept-win')
    }
    assert.equal(await cutIn.getAttribute('data-achieved'), missed ? null : goal)
    assert.equal(await cutIn.getAttribute('data-missed'), missed ? '' : null)
    assert.equal(await page.locator('#win-cut-in-title').textContent(), goal && !missed ? 'チャレンジ達成！' : '跳満')
    assert.equal(await page.locator('#win-cut-in-detail').textContent(), detail)
    assert.equal(await particles.count(), count)
    if (missed) {
      assert.equal(await cutIn.evaluate(element => element.style.getPropertyValue('--cut-rays')), '0')
      assert.equal(await cutIn.evaluate(element => element.style.getPropertyValue('--cut-glow')), '0.3')
    }
    await assertPlayFits(page, '#again')
    if (process.env.CHALLENGE_SCREENSHOTS && variant && variant !== 'reduced') {
      await cutIn.evaluate(element => {
        for (const animation of element.getAnimations({ subtree: true })) {
          animation.pause()
          animation.currentTime = 710
        }
      })
      await page.locator('.flight').waitFor({ state: 'detached' })
      await page.screenshot({ path: join(process.env.CHALLENGE_SCREENSHOTS, `${variant}.png`) })
    }
    await page.click('#back')
    assert.ok(await cutIn.isHidden())
    assert.equal(await particles.count(), 0)
    if (goal) await page.click('#back')
  }
}))

test('和了区分・役満・音量エンベロープと動きを減らす設定を画面幅ごとに確認する', () => fresh(async (context, page) => {
  await useWalls(context, winCases.map(({ tiles, firstDraw }) =>
    firstDraw ? tiles : [...tiles.slice(0, 4), 28, tiles[4]]), true)
  await page.goto(origin + production)
  for (const { han, yaku, stage, title, width, height, firstDraw } of winCases) {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion: han === 7 ? 'reduce' : 'no-preference' })
    const beforePlay = await page.evaluate(() => window.toneSchedules.length)
    await page.click('#play')
    const firstWinTone = firstDraw ? beforePlay : await page.evaluate(() => window.toneSchedules.length)
    if (!firstDraw) await page.locator('#hand button.drawn').click()
    assert.equal(await page.locator('#status').textContent(), 'ツモ！')
    assert.equal(await page.locator('#player').getAttribute('data-celebration'), stage)
    assert.equal(await page.locator('#result-title').textContent(), title)
    assert.equal(await page.locator('#result-detail').textContent(),
      !han ? yaku : title ? `${han} 翻 ・ ${yaku}` : `${yaku} ・ ${han} 翻`)
    const cutIn = page.locator('#win-cut-in')
    const double = firstDraw && stage === 'tenhou' && yaku.includes('清老頭')
    assert.ok(await cutIn.isVisible())
    assert.equal(await cutIn.getAttribute('data-stage'), double ? 'double-yakuman' : stage)
    assert.equal(await page.locator('#win-cut-in-title').textContent(), title || 'ツモ！')
    assert.equal(await page.locator('#win-cut-in-detail').textContent(), han ? `${han} 翻` : yaku)
    assert.equal(await cutIn.evaluate(element => getComputedStyle(element).pointerEvents), 'none')
    const bounds = await cutIn.boundingBox()
    const maxSize = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))
    assert.ok(bounds.width <= Math.min(width, 46 * maxSize))
    assert.ok(bounds.height <= Math.min(height, 32 * maxSize))
    assert.equal(await page.locator('#win-particles span').count(),
      han === 7 ? 0 : ({ mangan: 16, haneman: 20, baiman: 26, chinroutou: 36, tenhou: double ? 44 : 40 }[stage] ?? 12))
    if (han === 7) {
      assert.equal(await cutIn.evaluate(element => element.getAnimations({ subtree: true }).length), 0)
      await cutIn.waitFor({ state: 'hidden' })
      assert.ok(await page.locator('#result').isVisible())
      assert.equal(await page.locator('#hand .tile').count(), 5)
    }
    const winTones = await page.evaluate(from => window.toneSchedules.slice(from), firstWinTone)
    const expectedCount = double ? 9 : { mangan: 6, haneman: 7, baiman: 8, chinroutou: 5, tenhou: 6 }[stage]
    const drawIndex = firstDraw ? 0 : 2
    assert.equal(winTones.length, drawIndex + 1 + expectedCount)
    if (!firstDraw) assert.deepEqual(winTones.slice(0, drawIndex).map(tone => tone.pitch), [155, 390])
    const draw = winTones[drawIndex]
    assert.equal(draw.pitch, 620)
    const fanfare = winTones.slice(drawIndex + 1)
    if (stage === 'mangan') assert.deepEqual(fanfare.map(tone => Math.round(tone.pitch)), [196, 392, 587, 784, 1175, 1568])
    const soundDelay = fanfare[0].start - draw.start
    assert.ok(soundDelay >= .18 && soundDelay <= .24)
    if (double) assert.ok(fanfare.some(tone => Math.round(tone.pitch) === 131))
    let combinedPeak = 0
    for (const { envelope, start } of fanfare) {
      const [onset, peak, end] = envelope
      assert.equal(onset.time, start)
      assert.equal(peak.method, 'exponentialRampToValueAtTime')
      assert.ok(peak.time - onset.time >= .079 && peak.time - onset.time <= .15)
      assert.ok(end.time > peak.time)
      assert.equal(end.method, 'linearRampToValueAtTime')
      assert.equal(end.value, 0)
      combinedPeak += peak.value
    }
    assert.ok(combinedPeak > 0 && combinedPeak <= .220001)
    const layout = await page.evaluate(() => {
      const [result, hand, again] = ['#result', '#hand', '#again'].map(selector =>
        document.querySelector(selector).getBoundingClientRect())
      return [result, hand, again].every(box => box.left >= 0 && box.right <= innerWidth) &&
        result.bottom <= hand.top && hand.bottom <= again.top
    })
    assert.ok(layout)
    if (han === 8) {
      const timing = await cutIn.evaluate(element => {
        const fade = element.querySelector('.win-effects').getAnimations()
          .find(animation => animation.animationName === 'effects-fade')
        const star = element.querySelector('#win-particles span').getAnimations()[0]
        const fullOpacity = fade.effect.getKeyframes().find(frame => Number(frame.opacity) === 1)
        return {
          rise: fullOpacity.computedOffset * fade.effect.getTiming().duration,
          particleDelay: star.effect.getTiming().delay - fade.effect.getTiming().delay,
        }
      })
      assert.ok(timing.rise >= 400 && timing.rise <= 600)
      assert.ok(timing.particleDelay >= 220 && timing.particleDelay <= 450)
    }
    if (process.env.WIN_SCREENSHOTS && [4, 6, 8, undefined].includes(han)) {
      const frame = time => cutIn.evaluate((element, currentTime) => {
        for (const animation of element.getAnimations({ subtree: true })) {
          animation.pause()
          animation.currentTime = currentTime
        }
      }, time)
      if (han === 8) {
        await frame(390)
        await page.screenshot({ path: join(process.env.WIN_SCREENSHOTS, 'baiman-intro.png') })
      }
      await frame(1030)
      await page.screenshot({
        path: join(process.env.WIN_SCREENSHOTS, `${stage}-${han ?? (firstDraw && width === 320 ? 'double' : 'yakuman')}.png`),
      })
    }
    const tones = await page.evaluate(() => window.canceledTones)
    await page.click('#back')
    assert.ok(await page.evaluate(previous => window.canceledTones > previous, tones))
    assert.equal(await page.locator('#win-cut-in:not([hidden])').count(), 0)
  }
}))

test('タブレット幅で設定とフォーカスを切り替え、途中終了・天和・最後のツモからホームへ戻れる', () => fresh(async (context, page) => {
  const ordinary = [0, 4, 8, 12, 16, 20, 24, 28, 32, 17, 21, 25, 29, 33, 13]
  const tenhou = [0, 4, 8, 12, 13]
  const lastDrawWin = [0, 4, 8, 12, 16, 20, 24, 28, 13]
  const tenpai = [4, 8, 20, 21, 24, 25, 28, 29, 32, 33, 34, 35, 30, 31]
  await useWalls(context, [ordinary, tenhou, lastDrawWin, tenpai, ordinary], true)
  await page.setViewportSize({ width: 768, height: 1024 })
  await page.goto(origin + production)
  await waitStatus(page)
  const closeSettings = async press => {
    const dialog = page.locator('#settings')
    await dialog.evaluate(element => {
      delete element.dataset.closed
      element.addEventListener('close', () => { element.dataset.closed = 'true' }, { once: true })
    })
    await press()
    await page.locator('#settings[data-closed="true"]').waitFor({ state: 'attached' })
  }
  assert.equal(await page.locator('#home-tiles .tile').count(), 5)
  assert.deepEqual(await page.evaluate(() => window.tones), [])
  await page.locator('#open-settings').press('Enter')
  const maxDraws = page.getByRole('group', { name: '最大ツモ回数' })
  assert.ok(await maxDraws.isVisible())
  await maxDraws.getByRole('radio', { checked: true }).press('ArrowDown')
  await closeSettings(() => page.getByRole('button', { name: '閉じる' }).press('Enter'))
  assert.equal(await page.evaluate(() => document.activeElement.id), 'open-settings')

  await page.locator('#play').press('Enter')
  assert.ok(await page.evaluate(() => document.activeElement.matches('#hand button')))
  assert.equal(await page.locator('#remaining').textContent(), '9')
  await page.locator('#open-settings').press('Enter')
  assert.equal(await maxDraws.count(), 0)
  assert.ok(await page.locator('#draw-limit input').first().isDisabled())
  await page.locator('#offline').waitFor({ state: 'visible' })
  await page.getByLabel('索子').check()
  assert.match(await page.locator('#hand img').first().getAttribute('src'), /\/assets\/sou/)
  await closeSettings(() => page.keyboard.press('Escape'))
  await page.locator('#hand button.drawn').click()
  await page.locator('#back').press('Enter')
  assert.equal(await page.evaluate(() => document.activeElement.id), 'play')
  assert.equal(await page.locator('#wins').textContent(), '0')
  assert.equal(await page.locator('#hand .tile, .flight').count(), 0)
  assert.ok(await page.evaluate(() => window.canceledTones > 0))
  assert.match(await page.locator('#home-tiles img').first().getAttribute('src'), /\/assets\/sou/)

  await page.locator('#play').press('Enter')
  assert.equal(await page.evaluate(() => document.activeElement.id), 'again')
  assert.match(await page.locator('#result').textContent(), /天和/)
  assert.ok(await page.evaluate(() => window.tones.some(tone => Math.round(tone) === 1568)))
  assert.equal(await page.locator('#wins').textContent(), '1')
  await page.locator('#back').press('Enter')
  assert.equal(await page.locator('#win-cut-in:not([hidden])').count(), 0)
  assert.equal(await page.locator('#wins').textContent(), '1')
  await page.locator('#open-settings').press('Enter')
  await page.locator('#draw-limit input[value="5"]').check()
  await closeSettings(() => page.keyboard.press('Escape'))
  await page.locator('#play').press('Enter')
  for (let count = 0; count < 4; count++) await page.locator('#hand button.drawn').click()
  assert.equal(await page.locator('#remaining').textContent(), '0')
  assert.equal(await page.locator('#status').textContent(), 'ツモ！')
  await page.locator('#back').press('Enter')
  await page.locator('#play').press('Enter')
  for (let count = 0; count < 5; count++) await page.locator('#hand button.drawn').click()
  assert.equal(await page.locator('#status').textContent(), '流局 ・ 聴牌')
  await page.locator('#back').press('Enter')
  assert.equal(await page.locator('#wait-tiles .tile, .flight').count(), 0)
  assert.equal(await page.locator('#wins').textContent(), '2')
  await page.locator('#play').press('Enter')
  assert.ok(await page.locator('#game').isVisible())
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 768)
}))

test('不正な応答では準備が完了せず、オンライン復帰時に再試行する', () => fresh(async (context, page) => {
  failedAsset = 'invalid'
  await page.goto(origin + production)
  await waitStatus(page, 'オフラインの準備に失敗しました')
  assert.deepEqual(await page.evaluate(() => caches.keys()), [])
  await page.click('#open-settings')
  assert.ok(await page.locator('#offline-retry').isVisible())
  const readyIcon = page.locator('#offline-ready-icon')
  assert.ok(await readyIcon.isHidden())
  await context.setOffline(true)
  failedAsset = undefined
  await context.setOffline(false)
  await waitStatus(page)
  assert.equal(await readyIcon.count(), 1)
  assert.ok(await readyIcon.isVisible())
  assert.ok(await page.locator('#offline-retry').isHidden())
}))

test('更新中の切断で旧版を維持し、再取得した更新はプレイ終了後に有効になる', () => fresh(async (context, page) => {
  await page.goto(origin + production)
  await waitStatus(page)
  await page.reload()
  const cachesBefore = await page.evaluate(() => caches.keys())
  await page.click('#play')
  const tilesBefore = await page.locator('#hand [data-id]').evaluateAll(tiles => tiles.map(tile => tile.dataset.id))
  productionFiles = updated
  failedAsset = 'disconnect'
  async function update() {
    return page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration()
      await registration.update()
      const worker = registration.installing
      if (!worker) return registration.waiting?.state
      return new Promise(resolve => {
        const check = () => {
          if (['installed', 'redundant'].includes(worker.state)) resolve(worker.state)
        }
        worker.addEventListener('statechange', check)
        check()
      })
    })
  }
  assert.equal(await update(), 'redundant')
  assert.deepEqual(await page.evaluate(() => caches.keys()), cachesBefore)
  const manifestName = tab => tab.evaluate(async () => (await (await fetch('./manifest.webmanifest')).json()).name)
  assert.equal(await manifestName(page), 'Mahjong5')
  await context.setOffline(true)
  const reopened = await context.newPage()
  await reopened.goto(origin + production)
  assert.equal(await manifestName(reopened), 'Mahjong5')
  assert.equal(await reopened.locator('#home-tiles .tile').count(), 5)
  assert.equal(await reopened.locator('#hand .tile').count(), 0)
  await reopened.close()
  await context.setOffline(false)
  failedAsset = 'invalid'
  assert.equal(await update(), 'redundant')
  assert.deepEqual(await page.evaluate(() => caches.keys()), cachesBefore)
  assert.equal(await manifestName(page), 'Mahjong5')
  failedAsset = undefined
  assert.equal(await update(), 'installed')
  assert.deepEqual(await page.locator('#hand [data-id]').evaluateAll(tiles => tiles.map(tile => tile.dataset.id)), tilesBefore)
  await page.close()
  page = await context.newPage()
  await page.goto(origin + production)
  await page.waitForFunction(async () => (await (await fetch('./manifest.webmanifest')).json()).name === 'Mahjong5 Updated')
  assert.notDeepEqual(await page.evaluate(() => caches.keys()), cachesBefore)
}))

test('本番と PR プレビューでキャッシュと既存の保存キーを分離する', () => fresh(async (context, page) => {
  await context.addInitScript(() => {
    localStorage.setItem('mahjong5.wins', '41')
    localStorage.setItem('mahjong5.test.pr-12.wins', '17')
    localStorage.setItem('mahjong5.tileSuit', 'pin')
    localStorage.setItem('mahjong5.test.pr-12.tileSuit', 'sou')
    localStorage.setItem('mahjong5.honorTiles', 'none')
    localStorage.setItem('mahjong5.test.pr-12.honorTiles', 'chun')
    Math.random = () => .999
  })
  await page.goto(origin + production)
  await waitStatus(page)
  const previewPage = await context.newPage()
  await previewPage.goto(origin + preview)
  await waitStatus(previewPage)
  await context.setOffline(true)
  for (const [tab, base, wins, suit] of [
    [page, production, '41', 'pin'], [previewPage, preview, '17', 'sou'],
  ]) {
    await tab.reload()
    assert.equal(await tab.evaluate(() => navigator.serviceWorker.controller?.scriptURL), origin + base + 'service-worker.js')
    assert.equal(await tab.locator('#wins').textContent(), wins)
    assert.ok((await tab.locator('#home-tiles img').first().getAttribute('src')).startsWith(`${base}assets/${suit}`))
    assert.equal(await tab.locator('#home-tiles .tile').last().getAttribute('aria-label'), '中')
  }
  const keys = await page.evaluate(() => caches.keys())
  assert.equal(keys.length, 2)
  for (const base of [production, preview]) assert.ok(keys.some(key => key.startsWith(`mahjong5-offline:${origin}${base}:`)))
}))

test('本番の更新ダウンロード中もプレイでき、準備後はオフラインでもホームで一度だけ適用する', t => fresh(async (context, page) => {
  const prepare = async () => {
    await page.goto(origin + production)
    await waitStatus(page)
    await page.reload()
  }
  await context.addInitScript(() => {
    window.explicitUpdates = 0
    const update = ServiceWorkerRegistration.prototype.update
    ServiceWorkerRegistration.prototype.update = function () {
      window.explicitUpdates++
      return update.call(this)
    }
  })
  await prepare()
  await page.click('#open-settings')
  const analyticsOff = page.getByRole('group', { name: 'アクセス解析' }).getByRole('radio', { name: 'OFF' })
  await analyticsOff.check()
  await page.keyboard.press('Escape')
  const start = performance.now()
  await page.click('#play')
  t.diagnostic(`通常時のホームからプレイ開始まで ${Math.round(performance.now() - start)} ms`)
  await page.click('#back')
  await page.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.getRegistration()
    return window.explicitUpdates > 0 && !registration.installing && !registration.waiting
  })
  assert.equal(await page.locator('#offline-update').textContent(), '')
  await context.setOffline(true)
  await page.reload()
  await waitStatus(page)
  await page.click('#play')
  await page.click('#back')
  assert.equal(await page.evaluate(() => window.explicitUpdates), 0)
  assert.equal(await page.locator('#offline-update').textContent(), '')

  await context.setOffline(false)
  await page.click('#play')
  productionFiles = updated
  const { promise, resolve } = Promise.withResolvers()
  holdAsset = promise
  try {
    await page.click('#back')
    await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration()).installing)
    assert.equal(await page.locator('#offline-update').textContent(), '')
    await page.click('#play', { timeout: 1500 })
  } finally {
    resolve()
    holdAsset = undefined
  }
  // A waiting worker alone is not proof that this update's cache is ready.
  // Confirm a verified, not-yet-active generation before disconnecting.
  await page.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.getRegistration()
    if (registration.waiting?.state !== 'installed') return false
    for (const cacheName of await caches.keys()) {
      if (!cacheName.startsWith(`mahjong5-offline:${registration.scope}:`)) continue
      const marker = key => caches.match(new URL(`?offline-cache=${key}`, registration.scope), { cacheName })
      if (await marker('verified') && !await marker('active')) return true
    }
    return false
  })
  assert.ok(await page.locator('#game').isVisible())
  assert.equal(await page.locator('#offline-update').textContent(), '')
  await context.setOffline(true)
  let reloads = 0
  page.on('framenavigated', frame => { if (frame === page.mainFrame()) reloads++ })
  const applyStart = performance.now()
  const reloaded = page.waitForEvent('load')
  await page.click('#back')
  await reloaded
  await waitStatus(page)
  t.diagnostic(`準備済みの更新をオフラインで適用してホーム表示まで ${Math.round(performance.now() - applyStart)} ms`)
  assert.equal(await page.evaluate(async () => (await (await fetch('./manifest.webmanifest')).json()).name), 'Mahjong5 Updated')
  await page.click('#open-settings')
  assert.ok(await analyticsOff.isChecked())
  await page.keyboard.press('Escape')
  await page.click('#play')
  await page.click('#back')
  assert.equal(reloads, 1)
  assert.equal(await page.evaluate(() => window.explicitUpdates), 0)
}))

test('PR プレビューの更新を設定中・役一覧閲覧中・複数タブ利用中は延期する', t => fresh(async (context, page) => {
  await page.goto(origin + preview)
  await waitStatus(page)
  await page.reload()
  await waitStatus(page)
  const other = await context.newPage()
  await other.goto(origin + preview)
  await other.click('#play')
  await page.bringToFront()
  await page.click('#play')
  const { promise, resolve } = Promise.withResolvers()
  holdAsset = promise
  previewFiles = updatedPreview
  try {
    await page.click('#back')
    await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration()).installing)
    await page.click('#open-settings')
  } finally {
    resolve()
    holdAsset = undefined
  }
  await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration()).waiting)
  assert.equal(await page.locator('#build-version').innerText(), 'バージョン 0123456\nTEST · PR #12')
  await page.keyboard.press('Escape')
  await page.click('#play')
  await page.click('#back')
  assert.ok(await other.locator('#game').isVisible())
  assert.equal(await page.locator('#offline-update').textContent(), '')
  await page.click('#open-yaku')
  await other.close()
  await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration()).waiting)
  assert.equal(await page.locator('#yaku-guide').isVisible(), true)
  assert.equal(await page.locator('#build-version span').first().textContent(), 'バージョン 0123456')
  const reloaded = page.waitForEvent('load')
  const start = performance.now()
  await page.keyboard.press('Escape')
  await reloaded
  await waitStatus(page)
  t.diagnostic(`PR プレビューで準備済みの更新を適用してホーム表示まで ${Math.round(performance.now() - start)} ms`)
  await page.click('#open-settings')
  assert.equal(await page.locator('#build-version').innerText(), 'バージョン fedcba9\nTEST · PR #12')
}))

test('適用要求に応答がなければ操作を再開し、次のホームで更新を適用できる', () => fresh(async (context, page) => {
  await page.addInitScript(() => {
    const send = ServiceWorker.prototype.postMessage
    ServiceWorker.prototype.postMessage = function (message, ...args) {
      if (message?.type === 'apply-update' && window.dropApply) return
      return send.call(this, message, ...args)
    }
  })
  await page.goto(origin + production)
  await waitStatus(page)
  await page.addInitScript(() => { window.dropApply = true })
  await page.reload()
  await page.click('#play')
  productionFiles = updated
  await page.click('#back')
  const status = page.locator('#offline-update')
  await status.waitFor({ state: 'visible' })
  assert.equal(await status.textContent(), '更新しています…')
  assert.ok(await page.locator('main[inert]').count())
  await status.waitFor({ state: 'hidden', timeout: 8000 })
  await page.click('#play')
  await page.evaluate(() => { window.dropApply = false })
  const reloaded = page.waitForEvent('load')
  await page.click('#back')
  await reloaded
  await waitStatus(page)
  assert.equal(await page.evaluate(async () => (await (await fetch('./manifest.webmanifest')).json()).name), 'Mahjong5 Updated')
  assert.equal(await page.locator('main[inert]').count(), 0)
}))

// Regression for #100: the page stays open across both automatic reloads.
for (const base of [production, preview]) {
  test(`連続更新: ${base} 登録取得と状態通知が停滞しても A → B → C を反映する`, () => fresh(async (context, page) => {
    await page.goto(origin + base)
    await waitStatus(page)
    await page.reload()
    await waitStatus(page)
    await page.click('#play')

    // Only the documents after automatic reload are affected.
    await page.addInitScript(() => {
      ServiceWorkerContainer.prototype.getRegistration = () => new Promise(() => {})
      const state = Object.getOwnPropertyDescriptor(ServiceWorker.prototype, 'state').get
      Object.defineProperty(ServiceWorker.prototype, 'state', {
        get() {
          const actual = state.call(this)
          return actual === 'activated' ? 'activating' : actual
        },
      })
    })

    const versions = base === production
      ? [[updated, 'bcdef01'], [third, 'cdef012']]
      : [[updatedPreview, 'fedcba9'], [thirdPreview, '7654321']]
    for (const [version, sha] of versions) {
      if (base === production) productionFiles = version
      else previewFiles = version
      const reloaded = page.waitForEvent('load')
      await page.click('#back')
      await reloaded
      await waitStatus(page)
      assert.equal(await page.locator('#build-version span').first().textContent(), `バージョン ${sha}`)
      assert.equal(await page.locator('main[inert]').count(), 0)
      // Offline play remains available between and after the updates.
      await context.setOffline(true)
      await page.click('#play')
      await page.click('#back')
      await waitStatus(page)
      await context.setOffline(false)
      await page.click('#play')
    }
  }))
}

test('登録取得が完了しない初回準備は失敗となり、次のホームで再試行できる', () => fresh(async (context, page) => {
  await page.addInitScript(() => {
    const get = ServiceWorkerContainer.prototype.getRegistration
    window.holdLookup = true
    ServiceWorkerContainer.prototype.getRegistration = function (...args) {
      return window.holdLookup ? new Promise(() => {}) : get.apply(this, args)
    }
    const timeout = window.setTimeout
    window.setTimeout = (callback, delay, ...args) =>
      timeout(callback, delay === 10000 ? 100 : delay, ...args)
  })
  await page.goto(origin + production)
  await waitStatus(page, 'オフラインの準備に失敗しました')
  assert.deepEqual(await page.evaluate(() => caches.keys()), [])
  await page.click('#play')
  await page.evaluate(() => { window.holdLookup = false })
  await page.click('#back')
  await waitStatus(page)
}))

test('更新確認が完了しなくても操作でき、次のホームで再確認できる', () => fresh(async (context, page) => {
  await page.goto(origin + production)
  await waitStatus(page)
  await page.addInitScript(() => {
    const update = ServiceWorkerRegistration.prototype.update
    window.updateCalls = 0
    window.updateTimedOut = false
    ServiceWorkerRegistration.prototype.update = function () {
      return ++window.updateCalls === 1 ? new Promise(() => {}) : update.call(this)
    }
    const timeout = window.setTimeout
    window.setTimeout = (callback, delay, ...args) =>
      timeout(() => {
        callback(...args)
        if (delay === 10000) window.updateTimedOut = true
      }, delay === 10000 ? 500 : delay)
  })
  await page.reload()
  await waitStatus(page)
  await page.waitForFunction(() => window.updateCalls === 1)
  await page.click('#play')
  await page.waitForFunction(() => window.updateTimedOut)
  productionFiles = updated
  const reloaded = page.waitForEvent('load')
  await page.click('#back')
  await reloaded
  await waitStatus(page)
  assert.equal(await page.locator('#build-version span').first().textContent(), 'バージョン bcdef01')
}))

test('状態通知が停滞しても検証済みキャッシュの根拠なしに準備完了としない', () => fresh(async (context, page) => {
  await page.goto(origin + production)
  await waitStatus(page)
  const marker = await page.evaluate(async () => {
    const [name] = await caches.keys()
    const cache = await caches.open(name)
    const marker = (await cache.keys()).find(key => key.url.endsWith('?offline-cache=verified')).url
    await cache.delete(marker)
    // Another generation's verified marker cannot establish readiness.
    await (await caches.open(name + ':other')).put(marker, new Response())
    return { name, marker }
  })
  await page.addInitScript(() => {
    const state = Object.getOwnPropertyDescriptor(ServiceWorker.prototype, 'state').get
    Object.defineProperty(ServiceWorker.prototype, 'state', {
      get() { return state.call(this) === 'activated' ? 'activating' : state.call(this) },
    })
    const timeout = window.setTimeout
    window.setTimeout = (callback, delay, ...args) =>
      timeout(callback, delay === 45000 ? 500 : delay, ...args)
  })
  await context.setOffline(true)
  await page.reload()
  await waitStatus(page, 'オフラインの準備に失敗しました')
  await page.evaluate(async ({ name, marker }) => {
    await (await caches.open(name)).put(marker, new Response())
    await caches.delete(name + ':other')
  }, marker)
  await page.click('#open-settings')
  await page.click('#offline-retry')
  await waitStatus(page)
}))

test('固定牌の和了演出を各画面幅で撮影する', { skip: !process.env.WIN_SCREENSHOTS }, () => fresh(async (context, page) => {
  const sizes = [[390, 844], [768, 1024], [1280, 800], [1920, 1080]]
  const cases = winCases.filter(({ han }) => han !== 7)
  await useWalls(context, sizes.flatMap(() => cases.map(({ tiles, firstDraw }) =>
    firstDraw ? tiles : [...tiles.slice(0, 4), 28, tiles[4]])))
  await page.goto(origin + production)
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    for (const { firstDraw, yaku } of cases) {
      await page.click('#play')
      if (!firstDraw) await page.locator('#hand button.drawn').click()
      const cutIn = page.locator('#win-cut-in')
      const stage = await cutIn.getAttribute('data-stage')
      assert.equal(await page.locator('#status').textContent(), 'ツモ！')
      assert.ok((await page.locator('#result-detail').textContent()).includes(yaku))
      for (const [label, time] of [['rise', 430], ['peak', 990], ['fade', 1440], ['settled', 2000]]) {
        await page.evaluate(currentTime => {
          for (const animation of document.getAnimations()) {
            animation.pause()
            animation.currentTime = currentTime
          }
        }, time)
        await page.screenshot({ path: join(process.env.WIN_SCREENSHOTS, `${width}-${stage}-${label}.png`) })
      }
      await page.click('#back')
    }
  }
}))

test('実験的な機能の初期値・切替・旧設定と累計の復元を確認する', () => fresh(async (context, page) => {
  const sizes = page.getByRole('group', { name: '手牌の枚数' })
  const experimental = page.getByRole('group', { name: '実験的な機能' })
  const on = experimental.getByRole('radio', { name: 'ON', exact: true })
  const off = experimental.getByRole('radio', { name: 'OFF', exact: true })
  const eleven = sizes.getByRole('radio', { name: '11 枚', exact: true })
  const eight = sizes.getByRole('radio', { name: '8 枚', exact: true })
  await page.goto(origin + production)
  await page.click('#open-settings')
  assert.ok(await off.isChecked())
  assert.equal(await eleven.count(), 0)
  assert.equal(await page.locator('#play').textContent(), '5 枚で遊ぶ')

  await page.evaluate(() => {
    for (const [key, value] of Object.entries({ handSize: '11', wins11: '7', challengeAchievements11: '3',
      drawLimit11: '20', wins8: '2', drawLimit8: '10' })) localStorage.setItem(`mahjong5.${key}`, value)
  })
  await page.reload()
  await page.click('#open-settings')
  assert.ok(await off.isChecked())
  assert.ok(await eight.isChecked())
  assert.equal(await eleven.count(), 0)
  assert.equal(await page.evaluate(() => localStorage.getItem('mahjong5.handSize')), '8')
  await on.check()
  await eleven.check()
  assert.equal(await page.locator('#play').textContent(), '11 枚で遊ぶ')
  assert.equal(await page.locator('#wins').textContent(), '7')
  assert.equal(await page.locator('#achievements').textContent(), '3')
  assert.ok(await page.locator('#draw-limit').getByRole('radio', { name: '20 回' }).isChecked())
  await off.check()
  assert.equal(await eleven.count(), 0)
  assert.ok(await eight.isChecked())
  assert.equal(await page.locator('#play').textContent(), '8 枚で遊ぶ')
  assert.equal(await page.locator('#wins').textContent(), '2')
  assert.ok(await page.locator('#draw-limit').getByRole('radio', { name: '10 回' }).isChecked())
  await page.keyboard.press('Escape')
  await page.click('#open-yaku')
  assert.doesNotMatch(await page.locator('#yaku-guide').innerText(), /一気通貫|三暗刻/)
  await page.close()
  const reopened = await context.newPage()
  await reopened.goto(origin + production)
  await reopened.click('#open-settings')
  assert.ok(await reopened.getByRole('group', { name: '実験的な機能' }).getByRole('radio', { name: 'OFF' }).isChecked())
  assert.ok(await reopened.getByRole('radio', { name: '8 枚', exact: true }).isChecked())
  assert.equal(await reopened.getByRole('radio', { name: '11 枚', exact: true }).count(), 0)
  assert.deepEqual(await reopened.evaluate(() => ['experimentalFeatures', 'wins11', 'challengeAchievements11', 'drawLimit11']
    .map(key => localStorage.getItem(`mahjong5.${key}`))), ['off', '7', '3', '20'])
}))

test('11 枚をオフラインで遊び、各枚数の設定・記録と全画面の操作性を確認する', () => fresh(async (context, page) => {
  const noten = [0, 1, 2, 3, 12, 13, 14, 15, 24, 25]
  const opening = [4, 5, 6, 16, 17, 18, 36, 37, 32, 33]
  await useWalls(context, [noten, [...opening, 38], [...opening, 0, 8, 12, 20, 38], [...opening, 38]])
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(origin + preview)
  await waitStatus(page)
  await page.evaluate(() => {
    const prefix = 'mahjong5.test.pr-12.'
    for (const [key, value] of Object.entries({ wins: '19', challengeAchievements: '7', drawLimit: '15',
      wins8: '8', challengeAchievements8: '2', drawLimit8: '10' })) localStorage.setItem(prefix + key, value)
  })
  await page.reload()
  await context.setOffline(true)
  await page.click('#open-settings')
  await page.getByRole('group', { name: '実験的な機能' }).getByRole('radio', { name: 'ON' }).check()
  await page.keyboard.press('Escape')
  await selectHandSize(page, 11)
  await page.reload()
  assert.equal(await page.locator('#play').textContent(), '11 枚で遊ぶ')
  assert.equal(await page.locator('#home-tiles .tile').count(), 11)
  assert.equal(await page.locator('#wins').textContent(), '0')
  assert.equal(await page.locator('#achievements').textContent(), '0')

  const viewports = [[320, 568], [375, 812], [812, 375], [780, 360], [568, 320], [812, 280], [768, 1024], [1280, 800]]
  async function fit(selectors) {
    assert.deepEqual(await page.evaluate(selectors => {
      const outside = selectors.filter(selector => [...document.querySelectorAll(selector)].some(element => {
        const { top, bottom, left, right } = element.getBoundingClientRect()
        return top < -1 || bottom > innerHeight + 1 || left < -1 || right > innerWidth + 1
      }))
      return { outside, scroll: document.documentElement.scrollWidth - innerWidth }
    }, selectors), { outside: [], scroll: 0 })
  }
  for (const [width, height] of viewports) {
    await page.setViewportSize({ width, height })
    await fit(['.top', '#home-tiles .tile', '#play', '#open-challenge'])
  }
  await page.setViewportSize({ width: 320, height: 568 })
  await page.click('#open-yaku')
  assert.ok(await page.getByRole('heading', { name: '一気通貫' }).isVisible())
  assert.ok(await page.getByRole('heading', { name: '三暗刻' }).isVisible())
  assert.equal(await page.getByRole('heading', { name: '混老頭' }).count(), 0)
  assert.equal(await page.getByRole('heading', { name: '清老頭' }).count(), 0)
  assert.ok(await page.locator('#yaku-groups article').evaluateAll(entries =>
    entries.every(entry => entry.querySelectorAll('.tile').length === 11 &&
      entry.querySelector('.yaku-tiles').scrollWidth === entry.querySelector('.yaku-tiles').clientWidth)))
  await page.keyboard.press('Escape')

  const limit = page.locator('#draw-limit')
  await page.click('#open-settings')
  assert.equal(await limit.locator('input:checked').inputValue(), '5')
  await limit.locator('input[value="all"]').check()
  await page.keyboard.press('Escape')
  await page.click('#play')
  assert.equal(await page.locator('#remaining').textContent(), '29')
  const drawn = page.locator('#hand button.drawn')
  for (const [width, height] of viewports) {
    await page.setViewportSize({ width, height })
    await page.mouse.move(0, 0)
    await fit(['.top', '#hand .tile'])
    const boxes = await page.locator('#hand button').evaluateAll(tiles => tiles.map(tile => {
      const { left, right, top, height } = tile.getBoundingClientRect()
      return { left, right, top, height }
    }))
    assert.equal(boxes.length, 11)
    assert.ok(boxes.every((box, index) => box.left >= (boxes[index - 1]?.right ?? 0) - .1 &&
      Math.abs(box.top - boxes[0].top) < .1 && box.height >= 44), JSON.stringify({ width, height, boxes }))
    assert.ok(boxes[10].left - boxes[9].right > boxes[1].left - boxes[0].right)
  }
  await page.setViewportSize({ width: 812, height: 280 })
  for (let i = 0; i < 30; i++) await drawn.click()
  assert.equal(await page.locator('#status').textContent(), '流局 ・ 不聴')
  assert.equal(await page.locator('#discards .tile').count(), 30)
  assert.equal(await page.locator('#hand .tile').count(), 10)
  for (const [width, height] of [[812, 375], [780, 360], [568, 320], [812, 280]]) {
    await page.setViewportSize({ width, height })
    await fit(['.top', '#discards .tile', '#hand .tile', '#again'])
  }
  await page.click('#again')
  assert.equal(await page.locator('#status').textContent(), 'ツモ！')
  assert.equal(await page.locator('#hand .win-meld').count(), 9)
  assert.equal(await page.locator('#hand .win-pair').count(), 2)
  await page.click('#back')
  await page.click('#open-challenge')
  assert.equal(await page.locator('#challenge-hand-size').textContent(), '11 枚麻雀')
  assert.equal(await page.locator('#challenge-draw-limit').textContent(), '最後まで（30 回）')
  for (const [width, height] of viewports) {
    await page.setViewportSize({ width, height })
    await fit(['.top', '#challenge-goals button'])
  }
  await page.setViewportSize({ width: 812, height: 280 })
  await page.click('#open-settings')
  await limit.locator('input[value="5"]').check()
  await page.keyboard.press('Escape')
  await page.locator('[data-goal="yakuman"]').click()
  for (let i = 0; i < 4; i++) await drawn.click()
  assert.equal(await page.locator('#remaining').textContent(), '0')
  await fit(['.top', '#discards .tile', '#hand .tile', '#accept-win'])
  await page.click('#accept-win')
  assert.match(await page.locator('#result-detail').textContent(), /9 翻.*対々和.*三暗刻.*目標未達成/)
  await fit(['.top', '#hand .tile', '#again'])
  await page.click('#back')
  await page.locator('[data-goal="baiman"]').click()
  assert.match(await page.locator('#result-detail').textContent(), /天和.*チャレンジ達成/)
  await fit(['.top', '#hand .tile', '#again'])
  await page.click('#back')
  await page.click('#back')
  await page.reload()
  assert.equal(await page.locator('#play').textContent(), '11 枚で遊ぶ')
  assert.equal(await page.locator('#wins').textContent(), '3')
  assert.equal(await page.locator('#achievements').textContent(), '1')
  for (const [size, wins, achievements, draws] of [[5, '19', '7', '15'], [8, '8', '2', '10'], [11, '3', '1', '5']]) {
    await selectHandSize(page, size)
    assert.equal(await page.locator('#wins').textContent(), wins)
    assert.equal(await page.locator('#achievements').textContent(), achievements)
    await page.click('#open-settings')
    assert.equal(await limit.locator('input:checked').inputValue(), draws)
    await page.keyboard.press('Escape')
  }
  assert.equal(await page.evaluate(() => localStorage.getItem('mahjong5.wins11')), null)
}))
