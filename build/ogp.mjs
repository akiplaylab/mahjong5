import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'

const font = readFileSync('src/style.css', 'utf8').match(/font-family: ([^;]+);/)[1]
const height = 208
const width = height * 66 / 90
const tiles = ['pin3', 'pin4', 'pin5', 'ji7', 'ji7'].map((tile, index) => {
  const data = readFileSync(`src/tiles/${tile}.svg`, 'base64')
  const x = 600 + (index - 2) * (width + 4) - width / 2
  return `<image x="${x}" y="328" width="${width}" height="${height}" href="data:image/svg+xml;base64,${data}"/>`
})

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="100%" height="100%" fill="white"/>
<g fill="#064B27" text-anchor="middle" font-family='${font}' font-weight="700">
  <text x="600" y="172" font-size="104">Mahjong5</text>
  <text x="600" y="260" font-size="50">5枚から遊ぶ麻雀</text>
</g>
${tiles.join('\n')}
</svg>`

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL })
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
  await page.setContent(`<!doctype html><style>body{margin:0}svg{display:block}</style>${svg}`)
  await page.locator('body > svg').screenshot({ path: 'public/ogp.png', scale: 'css' })
} finally {
  await browser.close()
}
