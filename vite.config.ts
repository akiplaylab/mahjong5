import { defineConfig } from 'vite'
import { offline } from './build/offline'

const pr = process.env.VITE_TEST_PR ?? ''
const previewNumber = /^[1-9]\d*$/.test(pr) ? pr : 'local'

export default defineConfig(({ mode }) => {
  const preview = mode === 'pages-test'
  const sha = (preview ? process.env.VITE_TEST_SHA : process.env.VITE_BUILD_SHA) ?? ''
  const revision = /^[a-f0-9]{7,40}$/.test(sha) ? sha.slice(0, 7) : ''
  const version = revision ? `バージョン ${revision}` : 'ローカルビルド'
  const previewLabel = previewNumber === 'local' ? 'TEST' : `TEST · PR #${previewNumber}`
  const previewLine = preview
    ? `<br><span id="preview-revision" data-preview-revision="${previewLabel} · ${revision || 'ローカルビルド'}">${previewLabel}</span>`
    : ''

  return {
    base: preview
      ? `/mahjong5/test/pr-${previewNumber}/`
      : mode === 'production' ? '/mahjong5/' : '/',
    build: { assetsInlineLimit: 0, copyPublicDir: false },
    plugins: [offline(), {
      name: 'build-version',
      transformIndexHtml: (html: string) => ({
        html: html.replace(/(<dialog id="settings"[\s\S]*?)(    <\/footer>)/,
          `$1      <p id="build-version"><span>${version}</span> <span aria-hidden="true">｜</span> <a href="https://akiplaylab.github.io/privacy/" target="_blank" rel="noopener">プライバシー</a>${previewLine}</p>\n$2`),
        tags: preview ? [{ tag: 'meta', attrs: { name: 'robots', content: 'noindex' }, injectTo: 'head' as const }] : [],
      }),
    }],
  }
})
