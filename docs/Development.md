# 開発ガイド

## ローカル開発とテスト

Node.js 22.14 以上と Git を用意します。

```sh
npm ci
npm run dev
```

ターミナルに表示された URL をブラウザーで開きます。配布用ビルドとプレビューは次のコマンドで実行します。

```sh
npm test
npm run build
npm run preview
```

`npm test` は配牌・打牌・ツモ・和了・流局、待ち牌、チャレンジ、役一覧の例、効果音、萬子 SVG の共通レイアウトを検証します。`npm run build` は型を確認し、静的ファイルを `dist/` に出力します。

```sh
npx playwright install chromium
npm run test:offline
```

インストール済みの Edge を使用する場合は、環境変数 `PLAYWRIGHT_CHANNEL=msedge` を設定します。ブラウザーテストでは各端末幅での対局操作、設定、再プレイ、役一覧の開閉・スクロール・対局状態の保持を確認します。本番と PR プレビューの両ビルドで、全 34 牌画像の事前取得とオフライン時のデコード、未プレイ状態からの起動、対局と音・演出、設定・集計の復元、準備失敗後の再試行、更新失敗時の復旧、更新適用の延期、環境の分離も確認します。

## GitHub Pages への公開

GitHub Actions の「Deploy to GitHub Pages」が `main` を[本番](https://akiplaylab.github.io/mahjong5/)に公開し、同じリポジトリから `main` へのオープン PR を `/mahjong5/test/pr-<PR 番号>/` に公開します。`main` への push と PR の作成・更新・再オープン・クローズ・編集で本番と[テスト環境一覧](https://akiplaylab.github.io/mahjong5/test/)が更新されます。タイトル変更は一覧に反映され、ベースを変更した PR やビルドに失敗した PR のプレビューは一覧から外れます。

マージ競合などで自動更新されない場合は、リポジトリの「Actions」→「Deploy to GitHub Pages」→「Run workflow」で `main` を選んで実行し、結果とテスト環境一覧を確認します。

PR プレビューを Windows の PowerShell で再現する例です。新しいシェルで実行し、`npm run preview` が表示する URL の `/mahjong5/test/pr-5/` を開きます。

```powershell
$env:VITE_TEST_PR = '5'
$env:VITE_TEST_SHA = '0123456789abcdef'
npm run build:test
npm run preview -- --mode pages-test
```

本番公開時は GitHub Actions のリポジトリ変数 `GA_MEASUREMENT_ID` をビルドの `VITE_GA_MEASUREMENT_ID` に渡します。公開先ごとの動作は[仕様書](Specification.md#設定集計互換性)を参照してください。配布時に同梱する素材の通知とライセンスは[出典と権利](NOTICE.md)を参照してください。

## 受け入れテスト

1. PR の作成・更新後、Actions の公開結果を確認します。iPhone・iPad・PC でテスト環境一覧から該当 PR を開き、設定下部の `バージョン <短縮 SHA>` と `TEST · PR #番号` が対象と一致することを確認します。
2. 通常プレイとチャレンジを試します。スマートフォンのブラウザー UI が表示されたまま、手牌・捨て牌、目標未達の「和了する」、局終了後の「もう一度」がスクロールなしで確認・操作できることを確認します。「最後まで」でもすべての捨て牌が見えること、本番と各 PR の設定・累計が独立していることを確認します。
3. レビュー後に依頼者が GitHub で PR をマージし、本番に反映されたことと PR がテスト環境一覧から消えたことを確認します。

### iPhone・iPad のホーム画面追加版

1. [利用ガイド](UserGuide.md#ホーム画面への追加とオフライン利用)に沿って Safari からホーム画面に追加します。アイコンが[編集原本](../assets/icon.svg)のデザインと一致することを確認します。古いアイコンが残っている場合はショートカットを追加し直します。通信できる状態でアイコンから開き、設定でオフライン準備の完了を確認します。
2. 一度も遊ばずに終了し、機内モードで Wi-Fi もオフにします。アイコンから再起動し、ホームと対局が表示されることを確認します。
3. 萬子・筒子・索子を順に選んで手牌と捨て牌の切り替えを確認します。打牌・ツモ・和了まで進め、演出と効果音を確認します。
4. ホームに戻り、牌種・最大ツモ回数・効果音を変更して累計和了を控え、オフラインのまま再起動して設定と累計が復元されることを確認します。

## 素材の生成と管理

萬子は [src/tiles/man-tiles.mjs](../src/tiles/man-tiles.mjs) を編集原本とし、共通の牌枠、漢数字と「萬」の配置、各グリフを定義します。漢数字は従来の中心位置を優先し、共通の下端制限を超える場合だけ上へ寄せます。`npm run generate:man-tiles` で `src/tiles/man1.svg` 〜 `man9.svg` を生成します。生成物は Git 管理対象外です。`npm run dev`、`npm run build`、`npm run build:test`、`npm run test:offline` の実行前にも自動生成します。直接 Vite を呼び出す場合は先に生成してください。編集中の原本を変更した場合は再生成してください。

アプリアイコンは [assets/icon.svg](../assets/icon.svg) を編集し、Chromium または上記の Edge 設定で派生素材を生成します。

```sh
node build/generate-icons.mjs
```

生成先は `public/` です。Apple Touch Icon は 180 px、通常版の PWA アイコンは 192・512 px、maskable 版は 512 px です。maskable 版の図柄は中央の直径 80% の円内に収めます。SVG favicon は原本と同一で、ICO は 16・32 px 版を収録します。

共有画像を更新するときは `public/ogp.png` を 1200 × 630 px で用意します。素材を更新したら出典・変更・ライセンス適用範囲を [NOTICE.md](NOTICE.md) に反映し、ビルドで素材と権利文書が同梱されることを確認します。研究・検証の記録は [調査資料](research/2026-12-03-mahjong5/README.md)を参照してください。
