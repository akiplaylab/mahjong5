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

async function useWalls(context, walls) {
  await context.addInitScript(walls => {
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
    const start = OscillatorNode.prototype.start
    const stop = OscillatorNode.prototype.stop
    window.canceledTones = 0
    OscillatorNode.prototype.start = function (...args) {
      window.tones.push(this.frequency.value)
      return start.apply(this, args)
    }
    OscillatorNode.prototype.stop = function (...args) {
      if (!args.length) window.canceledTones++
      return stop.apply(this, args)
    }
  }, walls)
}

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
  await page.getByLabel('5 回', { exact: true }).check()
  await page.getByLabel('OFF', { exact: true }).check()
  await page.getByLabel('ON', { exact: true }).check()
  await page.getByRole('button', { name: '閉じる' }).click()
  const tonesBefore = await page.evaluate(() => window.tones.length)
  await page.click('#play')
  assert.ok(await page.evaluate(before => window.tones[before] === 620, tonesBefore))
  await page.locator('#hand .drawn').click()
  assert.equal(await page.locator('#discards .tile').count(), 1)
  assert.equal(await page.locator('#status').textContent(), 'ツモ！')
  assert.equal(await page.locator('.win-burst span').count(), 12)
  assert.ok(await page.evaluate(() => window.tones.length) > tonesBefore)
  assert.equal(await page.locator('#wins').textContent(), '1')
  await page.reload()
  assert.equal(await page.locator('#home-wins').textContent(), '1')
  assert.ok(await page.locator('#game').isHidden())
  await page.click('#play')
  assert.equal(await page.locator('#remaining').textContent(), '4')
  assert.match(await page.locator('#hand img').first().getAttribute('src'), /\/assets\/sou/)
}))

for (const [label, base] of [['本番', production], ['PR プレビュー', preview]]) {
  test(`${label}で全セットの牌画像を事前取得し、オフラインでデコードできる`, () => fresh(async (context, page) => {
    const output = base === production ? original : previewFiles
    const tiles = [...output.keys()].filter(path => path.endsWith('.svg'))
    const names = [['man', 9], ['pin', 9], ['sou', 9], ['ji', 7]]
      .flatMap(([prefix, count]) => Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`))
    const pins = names.filter(name => name.startsWith('pin'))
    const expected = base === production ? names : [...names, ...names, ...names, ...pins, ...pins]
    assert.deepEqual(tiles.map(path => path.split('/').at(-1).split('-')[0]).sort(), expected.sort())
    if (base === production) {
      assert.doesNotMatch([...output.values()].join('\n'), /tile-design|tileDesign|牌デザイン|original-v[12]|pin-v[34]/)
      assert.ok(!output.has('NOTICE.md') && !output.has('ARPHICPL.TXT'))
      assert.ok(![...output.keys()].some(path => path.startsWith('original-v2/')))
    } else {
      assert.ok(output.has('NOTICE.md') && output.has('ARPHICPL.TXT'))
      assert.ok(output.has('original-v2/NOTICE.md') && output.has('original-v2/ARPHICPL.TXT'))
    }

    await page.goto(origin + base)
    await waitStatus(page)
    await page.close()
    await context.setOffline(true)
    page = await context.newPage()
    await page.goto(origin + base)
    await waitStatus(page)

    await page.evaluate(async paths => {
      await Promise.all(paths.map(async path => {
        const cached = await caches.match(path)
        if (!cached?.ok) throw new Error(`Tile missing from Cache Storage: ${path}`)
        const image = new Image()
        image.src = path
        await image.decode()
      }))
    }, tiles.map(path => base + path))
  }))
}

test('PR プレビューで局面を保持してオフラインで牌デザインを切り替え、再起動時に復元する', () => fresh(async (context, page) => {
  await useWalls(context, [[4, 8, 20, 21, 24, 25, 28, 29, 32], [0, 4, 8, 12, 16, 13]])
  await page.goto(origin + preview)
  await waitStatus(page)
  await page.evaluate(() => {
    localStorage.setItem('mahjong5.test.pr-12.tileDesign', 'unknown')
    localStorage.setItem('mahjong5.tileDesign', 'production')
  })
  await context.setOffline(true)
  await page.reload()
  await waitStatus(page)

  const snapshot = () => page.locator('#home-tiles .tile, #hand .tile, #discards .tile, #wait-tiles .tile').evaluateAll(faces =>
    faces.map(face => [face.className, face.getAttribute('aria-label'), face.dataset.id, face.dataset.rank]))
  const images = () => page.locator('main .tile img, #tile-suit img, #honor-tiles img').evaluateAll(tiles =>
    Promise.all(tiles.map(async tile => {
      await tile.decode()
      return tile.src
    })))
  const status = () => page.locator('#remaining, #wins, #status, #result').allTextContents()
  const open = () => page.click('#open-settings')
  const close = () => page.getByRole('button', { name: '閉じる' }).click()
  const current = page.getByLabel('A：現行')
  const original = page.getByLabel('B：オリジナル v1')
  const originalV2 = page.getByLabel('C：オリジナル v2')
  const withPinV3 = page.getByLabel('D：オリジナル v2 + 筒子 v3')
  const withPinV4 = page.getByLabel('E：オリジナル v2 + 筒子 v4')
  const switchDesign = async (choice, group, expectedCount, onlyPins = false) => {
    await open()
    const facesBefore = await snapshot()
    const statusBefore = await status()
    const imagesBefore = await images()
    assert.equal(await page.locator(group).count(), expectedCount)
    await choice.check()
    assert.deepEqual(await snapshot(), facesBefore)
    assert.deepEqual(await status(), statusBefore)
    const imagesAfter = await images()
    assert.equal(imagesAfter.length, imagesBefore.length)
    for (const [index, src] of imagesAfter.entries()) {
      const shouldChange = !onlyPins || /\/pin[1-9]-/.test(imagesBefore[index])
      assert.equal(src !== imagesBefore[index], shouldChange, imagesBefore[index])
    }
    await close()
  }

  await open()
  assert.ok(await current.isChecked())
  await page.getByLabel('筒子', { exact: true }).check()
  await page.getByLabel('OFF', { exact: true }).check()
  await close()
  await page.click('#play')
  await page.locator('#hand .drawn').click()
  await switchDesign(original, '#discards .tile', 1)
  await switchDesign(originalV2, '#discards .tile', 1)
  await switchDesign(withPinV3, '#discards .tile', 1, true)
  await switchDesign(withPinV4, '#discards .tile', 1, true)
  for (let i = 1; i < 5; i++) await page.locator('#hand .drawn').click()
  await switchDesign(originalV2, '#wait-tiles .tile', 2, true)
  await switchDesign(current, '#wait-tiles .tile', 2)
  await page.click('#again')
  await page.locator('#hand .drawn').click()
  assert.equal(await page.locator('#status').textContent(), 'ツモ！')
  await switchDesign(original, '#hand .win-meld', 3)
  await switchDesign(originalV2, '#hand .win-meld', 3)
  await switchDesign(withPinV3, '#hand .win-meld', 3, true)
  await switchDesign(withPinV4, '#hand .win-meld', 3, true)
  await page.reload()
  await open()
  assert.ok(await withPinV4.isChecked())
  assert.ok(await page.getByLabel('筒子', { exact: true }).isChecked())
  assert.ok(await page.getByLabel('OFF', { exact: true }).isChecked())
  assert.equal(await page.locator('#home-wins').textContent(), '1')
  await images()
  await context.setOffline(false)
  await page.goto(origin + production)
  assert.equal(await page.locator('#tile-design').count(), 0)
  assert.equal(await page.evaluate(() => localStorage.getItem('mahjong5.tileDesign')), 'production')
}))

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
    assert.equal(await page.locator('.win-burst').count(), 0)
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
  await page.getByLabel('筒子', { exact: true }).check()
  assert.deepEqual(await waitTiles.evaluateAll(tiles => tiles.map(tile => tile.getAttribute('aria-label'))), ['一筒', '四筒'])
  assert.match(await waitTiles.last().locator('img').getAttribute('src'), /\/assets\/pin4-/)
  assert.equal(await page.evaluate(() => window.tones.length), tonesBefore)
  await page.getByLabel('OFF', { exact: true }).check()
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

test('字牌とツモ上限を復元し、旧設定の 32 回を最後までとして扱う', () => fresh(async (context, page) => {
  await context.addInitScript(() => { Math.random = () => .999 })
  await page.goto(origin + production)
  await page.click('#play')
  assert.equal(await page.locator('#remaining').textContent(), '4')
  for (const [saved, honorTiles, remaining] of [
    ['5', 'none', '4'], ['10', 'none', '9'], ['15', 'chun', '14'], ['20', 'chun', '19'],
    ['32', 'invalid', '35'], ['32', 'none', '31'], ['all', 'chun', '35'], ['invalid', 'invalid', '4'],
  ]) {
    await page.evaluate(([saved, honorTiles]) => {
      localStorage.setItem('mahjong5.drawLimit', saved)
      localStorage.setItem('mahjong5.honorTiles', honorTiles)
    }, [saved, honorTiles])
    await page.reload()
    const pair = honorTiles === 'none' ? '五萬' : '中'
    assert.deepEqual(await page.locator('#home-tiles .tile').evaluateAll(tiles =>
      tiles.map(tile => tile.getAttribute('aria-label'))), ['二萬', '三萬', '四萬', pair, pair])
    await page.click('#open-settings')
    const limitLabel = saved === '32' || saved === 'all' ? '最後まで' : `${saved === 'invalid' ? 5 : saved} 回`
    assert.ok(await page.getByLabel(limitLabel, { exact: true }).isChecked())
    await page.keyboard.press('Escape')
    await page.click('#play')
    assert.equal(await page.locator('#remaining').textContent(), remaining)
    assert.equal(await page.evaluate(() => localStorage.getItem('mahjong5.drawLimit')), saved)
  }
}))

test('オフラインで中の設定と表示を切り替え、36 ツモ後の中待ちと再プレイを確認する', () => fresh(async (context, page) => {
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
  await page.getByLabel('なし', { exact: true }).check()
  assert.equal(await pair.getAttribute('aria-label'), '五萬')
  await page.reload()
  assert.equal(await pair.getAttribute('aria-label'), '五萬')
  await page.click('#open-settings')
  await page.getByLabel('中あり', { exact: true }).check()
  assert.match(await pair.locator('img').getAttribute('src'), /\/assets\/ji7-/)
  await page.getByLabel('最後まで', { exact: true }).check()
  await page.keyboard.press('Escape')

  await page.click('#play')
  assert.equal(await page.locator('#remaining').textContent(), '35')
  assert.equal(await drawn.getAttribute('aria-label'), '中を捨てる')
  await drawn.click()
  await page.click('#open-settings')
  assert.ok(await honorTiles.isHidden())
  assert.ok(await honorTiles.locator('input').first().isDisabled())
  assert.ok(await page.locator('#draw-limit input').first().isDisabled())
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
  await page.click('#return-home')
  assert.equal(await page.locator('#home-wins').textContent(), '1')
  assert.equal(await page.evaluate(() => localStorage.getItem('mahjong5.drawLimit')), 'all')
  assert.equal(await page.evaluate(() => localStorage.getItem('mahjong5.honorTiles')), 'chun')
}))

test('タブレット幅で設定とフォーカスを切り替え、途中終了・天和・最後のツモからホームへ戻れる', () => fresh(async (context, page) => {
  const ordinary = [0, 4, 8, 12, 16, 20, 24, 28, 32, 17, 21, 25, 29, 33, 13]
  const tenhou = [0, 4, 8, 12, 13]
  const lastDrawWin = [0, 4, 8, 12, 16, 20, 24, 28, 13]
  const tenpai = [4, 8, 20, 21, 24, 25, 28, 29, 32, 33, 34, 35, 30, 31]
  await useWalls(context, [ordinary, tenhou, lastDrawWin, tenpai, ordinary])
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
  await page.getByLabel('10 回', { exact: true }).check()
  await closeSettings(() => page.getByRole('button', { name: '閉じる' }).press('Enter'))
  assert.equal(await page.evaluate(() => document.activeElement.id), 'open-settings')

  await page.locator('#play').press('Enter')
  assert.ok(await page.evaluate(() => document.activeElement.matches('#hand button')))
  assert.equal(await page.locator('#remaining').textContent(), '9')
  await page.locator('#open-settings').press('Enter')
  assert.equal(await maxDraws.count(), 0)
  assert.ok(await page.locator('#draw-limit input').first().isDisabled())
  await page.locator('#offline').waitFor({ state: 'visible' })
  assert.ok(await page.locator('#offline').isVisible())
  await page.getByLabel('索子').check()
  assert.match(await page.locator('#hand img').first().getAttribute('src'), /\/assets\/sou/)
  await closeSettings(() => page.keyboard.press('Escape'))
  await page.locator('#hand button.drawn').click()
  await page.locator('#return-home').press('Enter')
  assert.equal(await page.evaluate(() => document.activeElement.id), 'play')
  assert.equal(await page.locator('#home-wins').textContent(), '0')
  assert.equal(await page.locator('#hand .tile, .flight').count(), 0)
  assert.ok(await page.evaluate(() => window.canceledTones > 0))
  assert.match(await page.locator('#home-tiles img').first().getAttribute('src'), /\/assets\/sou/)

  await page.locator('#play').press('Enter')
  assert.equal(await page.evaluate(() => document.activeElement.id), 'again')
  assert.match(await page.locator('#result').textContent(), /天和/)
  assert.ok(await page.evaluate(() => window.tones.some(tone => Math.round(tone) === 1568)))
  assert.equal(await page.locator('#wins').textContent(), '1')
  await page.locator('#return-home').press('Enter')
  assert.equal(await page.locator('.win-burst').count(), 0)
  assert.equal(await page.locator('#home-wins').textContent(), '1')
  await page.locator('#open-settings').press('Enter')
  await page.getByLabel('5 回', { exact: true }).check()
  await closeSettings(() => page.keyboard.press('Escape'))
  await page.locator('#play').press('Enter')
  for (let count = 0; count < 4; count++) await page.locator('#hand button.drawn').click()
  assert.equal(await page.locator('#remaining').textContent(), '0')
  assert.equal(await page.locator('#status').textContent(), 'ツモ！')
  await page.locator('#return-home').press('Enter')
  await page.locator('#play').press('Enter')
  for (let count = 0; count < 5; count++) await page.locator('#hand button.drawn').click()
  assert.equal(await page.locator('#status').textContent(), '流局 ・ 聴牌')
  await page.locator('#return-home').press('Enter')
  assert.equal(await page.locator('#wait-tiles .tile, .flight').count(), 0)
  assert.equal(await page.locator('#home-wins').textContent(), '2')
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
  assert.equal(await page.locator('meta[name="revision"]').count(), 0)
  await context.setOffline(true)
  const reopened = await context.newPage()
  await reopened.goto(origin + production)
  assert.equal(await reopened.locator('meta[name="revision"]').count(), 0)
  assert.equal(await reopened.locator('#home-tiles .tile').count(), 5)
  assert.equal(await reopened.locator('#hand .tile').count(), 0)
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
  for (const [tab, base, wins, suit, pair] of [
    [page, production, '41', 'pin', '五筒'], [previewPage, preview, '17', 'sou', '中'],
  ]) {
    await tab.reload()
    assert.equal(await tab.evaluate(() => navigator.serviceWorker.controller?.scriptURL), origin + base + 'service-worker.js')
    assert.equal(await tab.locator('#home-wins').textContent(), wins)
    assert.ok((await tab.locator('#home-tiles img').first().getAttribute('src')).startsWith(`${base}assets/${suit}`))
    assert.equal(await tab.locator('#home-tiles .tile').last().getAttribute('aria-label'), pair)
  }
  const keys = await page.evaluate(() => caches.keys())
  assert.equal(keys.length, 2)
  for (const base of [production, preview]) assert.ok(keys.some(key => key.startsWith(`mahjong5-offline:${origin}${base}:`)))
}))
