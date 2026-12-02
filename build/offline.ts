import { createHash } from 'node:crypto'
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
        if (this.environment.config.mode === 'pages-test') {
          for (const [fileName, sourcePath] of [
            ['NOTICE.md', 'NOTICE.md'],
            ['ARPHICPL.TXT', 'ARPHICPL.TXT'],
            ['original-v2/NOTICE.md', 'original-v2/NOTICE.md'],
            ['original-v2/ARPHICPL.TXT', 'original-v2/ARPHICPL.TXT'],
            ['assets/ji6-original-v2.svg', 'original-v2/ji6.svg'],
          ]) {
            const source = await readFile(new URL(`../comparison/${sourcePath}`, import.meta.url))
            this.emitFile({ type: 'asset', fileName, source })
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
