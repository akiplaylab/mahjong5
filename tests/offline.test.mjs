import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { build } from 'vite'

const production = '/mahjong5/'
const preview = '/mahjong5/test/pr-12/'
const contentTypes = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }
const ready = 'オフラインでも遊べます'
let browser, server, origin, original, updated, previewFiles, productionFiles, failedAsset

async function files(mode, plugins = []) {
  const { output } = await build({ mode, plugins, logLevel: 'error', build: { write: false } })
  return new Map(output.map(file => [file.fileName, file.type === 'asset' ? file.source : file.code]))
}

before(async () => {
  process.env.VITE_TEST_PR = '12'
  original = await files('production')
  updated = await files('production', [{ name: 'test-revision', transformIndexHtml: html => html.replace('</head>', '<meta name="revision" content="updated"></head>') }])
  previewFiles = await files('pages-test')
  server = createServer((request, response) => {
    const { pathname } = new URL(request.url, origin)
    const base = pathname.startsWith(preview) ? preview : production
    const file = pathname.slice(base.length) || 'index.html'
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
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined })
})

after(async () => {
  await browser?.close()
  if (server) await new Promise(resolve => server.close(resolve))
})

async function fresh(run) {
  productionFiles = original
  failedAsset = undefined
  const context = await browser.newContext({ reducedMotion: 'no-preference' })
  try {
    await run(context, await context.newPage())
  } finally {
    await context.close()
  }
}

function waitStatus(page, status = ready) {
  return page.waitForFunction(expected => document.querySelector('#offline-status')?.textContent === expected, status)
}

test('未プレイからオフラインで再起動し、全牌とゲーム機能を利用できる', () => fresh(async (context, page) => {
  await context.addInitScript(() => {
    const ids = [0, 4, 8, 12, 16, 13]
    const wall = [...ids, ...Array.from({ length: 36 }, (_, id) => id).filter(id => !ids.includes(id))]
    const swaps = []
    for (let i = 35; i > 0; i--) {
      swaps.push((wall[i] + .5) / (i + 1))
      const removed = wall[i]
      for (let j = 0; j < i; j++) if (wall[j] === i) wall[j] = removed
    }
    const random = Math.random
    Math.random = () => swaps.shift() ?? random()
    window.tones = 0
    const start = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function (...args) {
      window.tones++
      return start.apply(this, args)
    }
  })
  await page.goto(origin + production)
  await waitStatus(page)
  assert.equal(await page.locator('#discards .tile').count(), 0)
  await page.close()
  await context.setOffline(true)
  page = await context.newPage()
  await page.goto(origin + production)
  await waitStatus(page)

  const tiles = [...original.keys()].filter(path => /\/((man|pin|sou)[1-9])-.*\.svg$/.test(path))
  const ranks = ['man', 'pin', 'sou'].flatMap(suit => Array.from({ length: 9 }, (_, i) => `${suit}${i + 1}`))
  assert.deepEqual(tiles.map(path => path.split('/').at(-1).split('-')[0]).sort(), ranks.sort())
  await page.evaluate(async paths => {
    await Promise.all(paths.map(path => {
      const image = new Image()
      image.src = path
      return image.decode()
    }))
  }, tiles)

  await page.click('#open-settings')
  for (const [label, suit] of [['筒子', 'pin'], ['索子', 'sou'], ['萬子', 'man'], ['索子', 'sou']]) {
    await page.getByLabel(label).check()
    assert.match(await page.locator('#hand img').first().getAttribute('src'), new RegExp(`/assets/${suit}`))
  }
  await page.getByLabel('5 回', { exact: true }).check()
  await page.getByLabel('OFF', { exact: true }).check()
  await page.getByLabel('ON', { exact: true }).check()
  await page.getByRole('button', { name: '閉じる' }).click()
  const tonesBefore = await page.evaluate(() => window.tones)
  await page.locator('#hand .drawn').click()
  assert.equal(await page.locator('#discards .tile').count(), 1)
  assert.equal(await page.locator('#status').textContent(), 'ツモ！')
  assert.equal(await page.locator('.win-burst span').count(), 12)
  assert.ok(await page.evaluate(() => window.tones) > tonesBefore)
  assert.equal(await page.locator('#wins').textContent(), '1')
  await page.reload()
  assert.equal(await page.locator('#wins').textContent(), '1')
  assert.equal(await page.locator('#remaining').textContent(), '4')
  assert.match(await page.locator('#hand img').first().getAttribute('src'), /\/assets\/sou/)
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
  assert.equal(await page.locator('meta[name="revision"]').count(), 0)
  await context.setOffline(true)
  const reopened = await context.newPage()
  await reopened.goto(origin + production)
  assert.equal(await reopened.locator('meta[name="revision"]').count(), 0)
  assert.equal(await reopened.locator('#hand .tile').count(), 5)
  await reopened.close()
  await context.setOffline(false)
  failedAsset = undefined
  assert.equal(await update(), 'installed')
  assert.deepEqual(await page.locator('#hand [data-id]').evaluateAll(tiles => tiles.map(tile => tile.dataset.id)), tilesBefore)
  await page.close()
  page = await context.newPage()
  await page.goto(origin + production)
  await page.waitForFunction(() => document.querySelector('meta[name="revision"]')?.content === 'updated')
}))

test('本番と PR プレビューでキャッシュと既存の保存キーを分離する', () => fresh(async (context, page) => {
  await context.addInitScript(() => {
    localStorage.setItem('mahjong5.wins', '41')
    localStorage.setItem('mahjong5.test.pr-12.wins', '17')
    localStorage.setItem('mahjong5.tileSuit', 'pin')
    localStorage.setItem('mahjong5.test.pr-12.tileSuit', 'sou')
    Math.random = () => .999
  })
  await page.goto(origin + production)
  await waitStatus(page)
  const previewPage = await context.newPage()
  await previewPage.goto(origin + preview)
  await waitStatus(previewPage)
  await context.setOffline(true)
  for (const [tab, base, wins, suit] of [[page, production, '41', 'pin'], [previewPage, preview, '17', 'sou']]) {
    await tab.reload()
    assert.equal(await tab.evaluate(() => navigator.serviceWorker.controller?.scriptURL), origin + base + 'service-worker.js')
    assert.equal(await tab.locator('#wins').textContent(), wins)
    assert.ok((await tab.locator('#hand img').first().getAttribute('src')).startsWith(`${base}assets/${suit}`))
  }
  const keys = await page.evaluate(() => caches.keys())
  assert.equal(keys.length, 2)
  for (const base of [production, preview]) assert.ok(keys.some(key => key.startsWith(`mahjong5-offline:${origin}${base}:`)))
}))
