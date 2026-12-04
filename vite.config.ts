import { defineConfig } from 'vite'
import { offline } from './build/offline'

const pr = process.env.VITE_TEST_PR ?? ''
const sha = process.env.VITE_TEST_SHA ?? ''
const previewNumber = /^[1-9]\d*$/.test(pr) ? pr : 'local'
const previewRevision = previewNumber !== 'local' && /^[a-f0-9]{7,40}$/.test(sha)
  ? `PR #${previewNumber} · ${sha.slice(0, 7)}`
  : 'ローカルビルド'

export default defineConfig(({ mode }) => ({
  base: mode === 'pages-test'
    ? `/mahjong5/test/pr-${previewNumber}/`
    : mode === 'production' ? '/mahjong5/' : '/',
  build: { assetsInlineLimit: 0, copyPublicDir: false },
  plugins: [offline(), ...(mode === 'pages-test' ? [{
    name: 'pages-preview',
    transformIndexHtml: (html: string) => ({
      html: html.replace(/(<dialog id="settings"[\s\S]*?)(<\/dialog>)/,
        `$1  <p id="preview-revision">TEST · ${previewRevision}</p>\n  $2`),
      tags: [{ tag: 'meta', attrs: { name: 'robots', content: 'noindex' }, injectTo: 'head' as const }],
    }),
  }] : [])],
}))
