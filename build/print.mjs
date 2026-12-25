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

function design(width, height, labels, hand, code = "") {
  const words = ['Mahjong5', '5枚から遊ぶ麻雀']
  const text = labels.map(([x,y,size], i) =>
    `<text x="${x}" y="${y}" font-size="${size}">${words[i]}</text>`)
  const [center, top, h, gap] = hand
  const w = h * 66 / 90
  const images = tiles.map((data,i) =>
    `<image x="${center+(i-2)*(w+gap)-w/2}" y="${top}" width="${w}" height="${h}" href="data:image/svg+xml;base64,${data}"/>`)

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="100%" height="100%" fill="white"/>
<g fill="#064B27" text-anchor="middle" font-family='${font}' font-weight="700">${text.join('\n')}</g>
${images.join('\n')}
${code}
</svg>`
}

const ogp = design(1200,630,[[600,172,104],[600,260,50]], [600,328,208,4])
const code = `<svg x="362" y="90" width="150" height="150" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><path d="${modules}"/></svg>`
const card = design(546,330,[[189,110,48],[189,153,25]], [189,185,72,4], code)
  .replace('width="546" height="330"', 'width="91mm" height="55mm"')
const marks = [14,105,196].map(x => `M${x} 6v4 M${x} 287v4`)
for (let y = 11; y <= 286; y += 55) marks.push(`M9 ${y}h4 M197 ${y}h4`)
const layouts = [
  {name: "a4", left: 14, top: 11, pitchX: 91, pitchY: 55, marks},
  {name: "a4-51604", left: 12.003, top: 7.039, pitchX: 95, pitchY: 57, marks: []}
]
const sheet = layout => `<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 210 297">
${layout.marks.length ? `<path d="${layout.marks.join(" ")}" stroke="#aaa" stroke-width=".15"/>` : ""}
${Array.from({length:10}, (_,i) => {
  return `<g transform="translate(${layout.left+i%2*layout.pitchX} ${layout.top+Math.floor(i/2)*layout.pitchY})">${card.replace('91mm','91').replace('55mm','55')}</g>`
}).join('\n')}
</svg>`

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

  for (const layout of layouts) {
    await page.setContent(`<!doctype html><style>@page{size:A4;margin:0}body{margin:0}svg{display:block}</style>${sheet(layout)}`)
    await page.pdf({path:`print/${layout.name}.pdf`,preferCSSPageSize:true,printBackground:true})
  }
} finally {
  await browser.close()
}

const cardPreview = createCanvas(546,330).getContext('2d')
cardPreview.drawImage(await loadImage('print/card.png'),0,0)
const ink = cardPreview.getImageData(0,0,546,330).data
const columns = new Set()
for (let i=0; i<ink.length; i+=4) {
  if (ink[i] < 240) columns.add(i/4 % 546)
}
const left = [...columns].filter(x => x < 340)
const right = [...columns].filter(x => x >= 340)
const gaps = [Math.min(...left), Math.min(...right)-Math.max(...left)-1, 545-Math.max(...right)]
assert(Math.max(...gaps)-Math.min(...gaps) <= 1)
assert(Math.min(...gaps) >= 18)
const quiet = Math.floor(150*4/side)
for (let y=0; y<150; y++) {
  for (let x=0; x<150; x++) {
    if (x < quiet || y < quiet || x >= 150-quiet || y >= 150-quiet) {
      assert.equal(ink[((90+y)*546+362+x)*4],255)
    }
  }
}
console.log('Card gaps:', gaps)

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
const pixels = preview.getContext("2d").getImageData(0,0,1200,630).data
assert(!ogp.includes("<path"))
assert(!pixels.some((value,index) => index%4 === 0 && value < 240 && (index < 1200*4*85 || index >= 1200*4*545)))

for (const layout of layouts) {
  const pdf = await getDocument({data:new Uint8Array(readFileSync(`print/${layout.name}.pdf`))}).promise
  assert.equal(pdf.numPages,1)
  const page = await pdf.getPage(1)
  const viewport = page.getViewport({scale:254/72})
  assert(Math.abs(viewport.width-2100)<5 && Math.abs(viewport.height-2970)<5)
  const canvas = createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height))
  await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise
  const printed = canvas.getContext('2d')
  for (const [x,y] of [[140,80],[1050,80],[1960,80], ...Array.from({length:6},(_,i)=>[110,110+i*550])]) {
    const mark = printed.getImageData(x-4,y-4,9,9).data
    assert.equal(mark.some((value,index) => index%4 === 0 && value < 220), layout.marks.length > 0)
  }
  for (let i=0; i<10; i++) {
    const x = layout.left + i%2 * layout.pitchX
    const y = layout.top + Math.floor(i/2) * layout.pitchY
    verify(canvas, Math.round(x*10)+583, Math.round(y*10)+130, 290)
  }
  console.log(layout.name, url)
}
