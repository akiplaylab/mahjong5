import { readFile, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const original = await readFile(new URL('../assets/icon.svg', import.meta.url), 'utf8')
const favicon = original.replace('<rect width="100" height="100" fill="#fff"/>', '<rect width="100" height="100" rx="12" fill="#fff"/>')
const maskable = original.replace('id="pips"', 'id="pips" transform="translate(50 50) scale(.86) translate(-50 -50)"')
const publicFile = name => new URL(`../public/${name}`, import.meta.url)
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined })

try {
  const page = await browser.newPage()
  async function rasterize(svg, size, alpha = false) {
    const url = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
    const png = await page.evaluate(async ({ url, size, alpha }) => {
      const image = new Image(size, size)
      image.src = url
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = size
      canvas.getContext('2d', { alpha }).drawImage(image, 0, 0, size, size)
      return canvas.toDataURL('image/png').split(',')[1]
    }, { url, size, alpha })
    return Buffer.from(png, 'base64')
  }

  await writeFile(publicFile('favicon.svg'), favicon)
  for (const [name, size, svg] of [
    ['apple-touch-icon.png', 180, original],
    ['icon-192.png', 192, original],
    ['icon-512.png', 512, original],
    ['icon-maskable-512.png', 512, maskable],
  ]) {
    await writeFile(publicFile(name), await rasterize(svg, size))
  }

  const sizes = [16, 32]
  const directory = Buffer.alloc(6 + 16 * sizes.length)
  directory.writeUInt16LE(1, 2)
  directory.writeUInt16LE(sizes.length, 4)
  const frames = []
  let offset = directory.length
  for (const [index, size] of sizes.entries()) {
    const png = await rasterize(favicon, size, true)
    const entry = 6 + 16 * index
    directory[entry] = directory[entry + 1] = size
    directory.writeUInt16LE(1, entry + 4)
    directory.writeUInt16LE(32, entry + 6)
    directory.writeUInt32LE(png.length, entry + 8)
    directory.writeUInt32LE(offset, entry + 12)
    frames.push(png)
    offset += png.length
  }
  await writeFile(publicFile('favicon.ico'), Buffer.concat([directory, ...frames]))
} finally {
  await browser.close()
}
