import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import type { Plugin } from 'vite'

export function offline(): Plugin {
  return {
    name: 'mahjong5-offline',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      async handler(_options, bundle) {
        const { base, publicDir } = this.environment.config
        if (publicDir && existsSync(publicDir)) {
          const entries = await readdir(publicDir, { recursive: true, withFileTypes: true })
          for (const entry of entries.filter(entry => entry.isFile())) {
            const path = join(entry.parentPath, entry.name)
            const fileName = relative(publicDir, path).split(sep).join('/')
            this.emitFile({ type: 'asset', fileName, source: await readFile(path) })
          }
        }
        this.emitFile({
          type: 'asset',
          fileName: 'web-common-LICENSE.txt',
          source: await readFile(new URL('../node_modules/@akiplaylab/web-common/LICENSE', import.meta.url)),
        })
        const notice = await readFile(new URL('../docs/NOTICE.md', import.meta.url), 'utf8')
        this.emitFile({
          type: 'asset',
          fileName: 'NOTICE.md',
          source: notice.replaceAll('](licenses/', ']('),
        })
        for (const fileName of ['ARPHICPL.TXT', 'CC0-1.0.txt']) {
          const source = await readFile(new URL(`../docs/licenses/${fileName}`, import.meta.url))
          this.emitFile({ type: 'asset', fileName, source })
        }
        const assets = Object.keys(bundle).sort().map(path => {
          const output = bundle[path]
          const content = output.type === 'asset' ? output.source : output.code
          return [path, createHash('sha256').update(content).digest('hex')]
        })
        const worker = await readFile(new URL('./service-worker.js', import.meta.url), 'utf8')
        const manifest = JSON.stringify({ base, assets })
        const revision = createHash('sha256').update(manifest).update(worker).digest('hex')
        this.emitFile({
          type: 'asset', fileName: 'service-worker.js',
          source: `const build = ${manifest}\nconst revision = ${JSON.stringify(revision)}\n${worker}`,
        })
      },
    },
  }
}
