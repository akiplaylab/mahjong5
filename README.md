# Mahjong5

**遊ぶほど、麻雀が見えてくる。**

手軽に遊び、形を発見し、自然と上達する。  
5 枚から始まる麻雀の楽しさ。

[![Mahjong5 — 5枚から遊ぶ麻雀](public/ogp.png)](https://akiplaylab.github.io/mahjong5/)

[**ブラウザーで遊ぶ**](https://akiplaylab.github.io/mahjong5/)

5 枚・8 枚の牌で、ツモと打牌を繰り返す一人用ブラウザーゲームです。短い局を重ねながら、麻雀の基本となる組み合わせに親しめます。設定で「実験的な機能」を ON にすると、11 枚でも遊べます。

- [コンセプト](docs/Concept.md) — 目指す体験と開発理念
- [利用ガイド](docs/UserGuide.md) — 遊び方、設定、ホーム画面への追加、オフライン利用
- [仕様書](docs/Specification.md) — ゲームルール、役と翻数、演出、保存と更新
- [開発ガイド](docs/Development.md) — ローカル開発、テスト、公開、素材の生成
- [素材の出典と権利](docs/NOTICE.md) — 牌画像、共有画像、アプリアイコンとライセンス

## OGP・名刺の生成

日本語フォントのある環境で `npm ci` と `npx playwright install chromium` を実行後、`npm run print` で生成します。Windows の Edge を使う場合は PowerShell で `$env:PLAYWRIGHT_CHANNEL="msedge"` を設定します。

- `public/ogp.png` は OGP 用の 1200 × 630 px 画像です。
- `print/card.svg` は 91 × 55 mm の名刺単体です。`print/card.png` はプレビューです。
- `print/a4.pdf` は A4 縦の片面10面付けです。印刷時は実際のサイズ（100%）を選択してください。

生成時に文字・牌・QR の配置、PDF の用紙寸法と裁断位置、OGP に QR がないことと PDF 全10面の QR のリンク先を検証します。

配布用の QR は余白込みで暫定 25 mm です。`print/comparison.pdf` は旧レイアウトの参考資料です。

エーワン 51604 用は `print/a4-51604.pdf` です。A4 実寸（100%）で印刷してください。公式テスト印刷 PDF に合わせ、左 12.003 mm、上 7.039 mm、横ピッチ 95 mm、縦ピッチ 57 mm とし、裁断線を省いています。
