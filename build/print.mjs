import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import QRCode from 'qrcode'
import { createCanvas, loadImage, Path2D } from '@napi-rs/canvas'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { BinaryBitmap, HybridBinarizer, RGBLuminanceSource, QRCodeReader } from '@zxing/library'

globalThis.Path2D = Path2D
const read = path => readFileSync(path, 'utf8')
const url = read('index.html').match(/property="og:url" content="([^"]+)"/)[1]
const font = read('src/style.css').match(/font-family: ([^;]+);/)[1]
const tiles = ['pin3', 'pin4', 'pin5', 'ji7', 'ji7'].map(tile =>
  Buffer.from(read(`src/tiles/${tile}.svg`)).toString('base64'))
const qr = QRCode.create(url, { errorCorrectionLevel: 'M' }).modules
const side = qr.size + 8
let modules = ''
for (let y = 0; y < qr.size; y++) {
  for (let x = 0; x < qr.size; x++) {
    if (qr.get(y, x)) modules += `M${x+4} ${y+4}h1v1h-1z`
  }
}

function design(width, height, labels, hand, code) {
  const words = ['Mahjong5', '5枚から遊ぶ麻雀']
  const text = labels.map(([x,y,size], i) =>
    `<text x="${x}" y="${y}" font-size="${size}">${words[i]}</text>`)
  const [center, top, h, gap] = hand
  const w = h * 66 / 90
  const images = tiles.map((data,i) =>
    `<image x="${center+(i-2)*(w+gap)-w/2}" y="${top}" width="${w}" height="${h}" href="data:image/svg+xml;base64,${data}"/>`)
  const [x,y,size] = code
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="100%" height="100%" fill="white"/>
<g fill="#064B27" text-anchor="middle" font-family='${font}' font-weight="700">${text.join('\n')}</g>
${images.join('\n')}
<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><path d="${modules}"/></svg>
</svg>`
}

const ogp = design(1200,630,[[600,100,78],[600,170,40]], [600,200,176,4], [504,402,192])
const makeCard = size => design(546,330,[[273,67,48],[273,110,25]], [273,125,62,4], [273-size*3,192,size*6])
  .replace('width="546" height="330"', 'width="91mm" height="55mm"')
const card = makeCard(12)
const marks = [14,105,196].map(x => `M${x} 6v4 M${x} 287v4`)
for (let y = 11; y <= 286; y += 55) marks.push(`M9 ${y}h4 M197 ${y}h4`)
const sheet = sizes => `<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 210 297">
<path d="${marks.join(' ')}" stroke="#aaa" stroke-width=".15"/>
${Array.from({length:10}, (_,i) => {
  const size = sizes?.[Math.floor(i/2)]
  const label = size ? `<text x="65" y="46" font-family="sans-serif" font-size="2.5" fill="#064B27">${size} mm</text>` : ""
  return `<g transform="translate(${14+i%2*91} ${11+Math.floor(i/2)*55})">${makeCard(size ?? 12).replace('91mm','91').replace('55mm','55')}${label}</g>`
}).join('\n')}
</svg>`

const sheets = [["a4"]]
if (process.argv.includes("--compare")) sheets.push(["comparison", [10,12,15,20,12]])
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL })
mkdirSync('print', {recursive:true})
try {
  const page = await browser.newPage({viewport:{width:1200,height:630}})
  for (const [name,svg] of [['public/ogp.png',ogp],['print/card.png',card]]) {
    await page.setContent(`<!doctype html><style>body{margin:0}svg{display:block}</style>${svg}`)
    const bounds = await page.locator('body > svg > *:not(rect) :is(text), image, body > svg > svg').evaluateAll(nodes =>
      nodes.map(node => node.getBoundingClientRect().toJSON()))
    const area = await page.locator('body > svg').boundingBox()
    for (const [i,a] of bounds.entries()) {
      assert(a.left >= 0 && a.top >= 0 && a.right <= area.width && a.bottom <= area.height)

      assert(!bounds.slice(0,i).some(b => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top))
    }
    if (svg === card) await page.addStyleTag({content:'body > svg {width:546px;height:330px}'})
    await page.locator('body > svg').screenshot({path:name,scale:'css'})
  }
  writeFileSync('print/card.svg',card)
  for (const [name,sizes] of sheets) {
    await page.setContent(`<!doctype html><style>@page{size:A4;margin:0}body{margin:0}svg{display:block}</style>${sheet(sizes)}`)
    await page.pdf({path:`print/${name}.pdf`,preferCSSPageSize:true,printBackground:true})
  }
} finally {
  await browser.close()
}

function verify(canvas,x,y,size) {
  const pixels = canvas.getContext('2d').getImageData(x,y,size,size).data
  const gray = Uint8ClampedArray.from({length:size*size}, (_,i) => pixels[i*4])
  const bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(gray,size,size)))
  assert.equal(new QRCodeReader().decode(bitmap).getText(),url)
}
const png = await loadImage('public/ogp.png')
assert.deepEqual([png.width,png.height],[1200,630])
const preview = createCanvas(1200,630)
preview.getContext('2d').drawImage(png,0,0)
verify(preview,490,388,220)
for (const [name,sizes] of sheets) {
  const pdf = await getDocument({data:new Uint8Array(readFileSync(`print/${name}.pdf`))}).promise
  assert.equal(pdf.numPages,1)
  const page = await pdf.getPage(1)
  const viewport = page.getViewport({scale:254/72})
  assert(Math.abs(viewport.width-2100)<5 && Math.abs(viewport.height-2970)<5)
  const canvas = createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height))
  await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise
  const printed = canvas.getContext('2d')
  for (const [x,y] of [[140,80],[1050,80],[1960,80], ...Array.from({length:6},(_,i)=>[110,110+i*550])]) {
    const mark = printed.getImageData(x-4,y-4,9,9).data
    assert(mark.some((value,index) => index%4 === 0 && value < 220))
  }
  for (let i=0; i<10; i++) {
    const size = sizes?.[Math.floor(i/2)] ?? 12
    verify(canvas,595+i%2*910-size*5-10,420+Math.floor(i/2)*550,size*10+20)
  }
  console.log(name, sizes ?? 12)
}
console.log(qr.size, side, url)
