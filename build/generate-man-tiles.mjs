import { writeFile } from 'node:fs/promises'
import { renderManTiles } from '../src/tiles/man-tiles.mjs'

for (const { name, svg } of renderManTiles()) {
  await writeFile(new URL(`../src/tiles/${name}`, import.meta.url), svg)
}
