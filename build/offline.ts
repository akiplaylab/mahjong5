import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { Plugin } from 'vite'

export function offline(): Plugin {
  return {
    name: 'mahjong5-offline',
    apply: 'build',
    enforce: 'post',
    generateBundle: {
      order: 'post',
      async handler(_options, bundle) {
        const base = this.environment.config.base
        const noticeFiles = ['NOTICE.md', 'ARPHICPL.TXT', 'CC0-1.0.txt'].map(fileName => ({
          fileName, url: new URL(`../${fileName}`, import.meta.url),
        }))
        if (noticeFiles.some(({ url }) => existsSync(url))) {
          for (const { fileName, url } of noticeFiles) {
            this.emitFile({ type: 'asset', fileName, source: await readFile(url) })
          }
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
