import assert from 'node:assert/strict'
import test from 'node:test'
import { renderManTiles } from '../src/tiles/man-tiles.mjs'

test('all nine man tiles share their frame, layout and lower glyph', () => {
  const tiles = renderManTiles()
  assert.deepEqual(tiles.map(tile => tile.name),
    Array.from({ length: 9 }, (_, i) => `man${i + 1}.svg`))
  const frames = new Set()
  const lower = new Set()
  const numerals = new Set()
  for (const [i, { svg }] of tiles.entries()) {
    assert.match(svg, /viewBox="0 0 66 90"/)
    assert.ok(svg.includes(`<title>${'一二三四五六七八九'[i]}萬</title>`))
    assert.match(svg, /Arphic Public License/)
    frames.add(svg.match(/<rect\b[^>]*\/>/)[0])
    const paths = svg.match(/<path\b[^>]*\/>/g)
    assert.equal(paths.length, 2)
    assert.match(paths[0], /transform="translate\(33 [\d.]+\) scale\(0\.041 -0\.041\)/)
    const y = Number(paths[0].match(/translate\(33 ([\d.]+)\)/)[1])
    assert.equal(y, i < 8 ? 23 : 21.276)
    assert.match(paths[1], /transform="translate\(33 60\.5\) scale\(0\.042 -0\.042\)/)
    numerals.add(paths[0].match(/ d="([^"]+)"/)[1])
    lower.add(paths[1])
  }
  assert.equal(frames.size, 1)
  assert.equal(lower.size, 1)
  assert.equal(numerals.size, 9)
  assert.deepEqual(renderManTiles(), tiles)
})
