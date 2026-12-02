# Mahjong5 牌画像 — 素材の出典と権利（最終採用版・2026-12-03）

## 萬子・字牌（白を除く）

- 書体: AR PL KaitiM Big5（文鼎 PL 中楷）、Version 2.10
- Copyright (c) 1994-1999, Arphic Technology Co., Ltd.
- ライセンス: Arphic Public License (Arphic-1999)
- 参照: https://packages.debian.org/trixie/fonts/fonts-arphic-bkai00mp
- ライセンス原文: 同梱 `ARPHICPL.TXT`（使用したフォントの name table の license description からそのまま抽出したもの）。
- 変更: 2026-12-02 にグリフを SVG パスへ変換、中心揃え、拡大縮小、同色の輪郭追加（v2 では太さ・文字間隔・字牌の拡大率を調整）、配色と共通牌枠の追加。各 SVG の desc にも明記。
- 対象: man1–9.svg、ji1–5.svg、ji7.svg の 15 種。
- フォントファイルは同梱しない。SVG は外部フォント不要。上記の公開パッケージから元フォントを入手できる。
- 単なる図版かフォントの派生物かの解釈に依存せず、保守的に上記 SVG は Arphic Public License の条件で提供する。公開リポジトリにもライセンス本文と変更表示を維持する。全牌を一律 CC0 としない。

## 筒子・索子・白

- 対象: pin1–9.svg、sou1–9.svg、ji6.svg（白）の 19 種。
- ChatGPT による幾何学形状・独自パスの設計。麻雀豆腐、FluffyStuff のファイルや既存牌画像のトレースは使用していない。
- 一般的な日本式牌の配置と配色を参考にした。
- ライセンス: [CC0 1.0 Universal（CC0-1.0）](https://creativecommons.org/publicdomain/zero/1.0/legalcode)。プロジェクト管理者が保有する権利の範囲で、この 19 種に適用する。第三者の権利やアプリ本体は適用対象外。
- ライセンス原文: 同梱の [CC0-1.0.txt](CC0-1.0.txt)。

## ファイル対応

66 × 90、既存ファイル名を維持。ji1–7 は東、南、西、北、發、白、中の順。

## 採用素材と変更

- 萬子・索子・字牌は [オリジナル v2 ZIP](https://github.com/akiplaylab/mahjong5/issues/32#issuecomment-7348103824) に収録された SVG を使用。
- 二筒〜九筒は [筒子 v4 ZIP](https://github.com/akiplaylab/mahjong5/issues/32#issuecomment-7351035234) に収録された SVG を使用。
- 一筒は [Issue #30 の確定済み v5 SVG](https://github.com/akiplaylab/mahjong5/issues/30) を使用。v4 の外径と中央配置を維持し、内側のリングを微調整。
- 二索〜九索 F：竹の形と配置調整。
- 一索 I：扇状の尾羽と目玉模様。
- 萬子・字牌 K：既存の Arphic グリフを太くし、萬子の上下間隔と字牌の大きさを調整。白は変更なし。
- 個別補正: man9.svg: lower glyph shifted +1.75 to maintain at least 1.2 units vertical clearance / ji5.svg: scale reduced to 0.061400 to fit

## 共有画像とアプリアイコン

出典は [Issue #23 に添付された承認済みの生成画像 3 点](https://github.com/akiplaylab/mahjong5/issues/23#issuecomment-7354534558)（`mahjong5-share-assets.zip`）です。

| 添付の原画像 | 派生素材と加工 |
| --- | --- |
| `ogp-source.png` | `ogp.png`。構図全体を 1200 × 630 px に収めています。 |
| `icon-source.png` | 編集原本 `assets/icon.svg`。承認画像から五筒を切り出し、同画像から採色した不透明な背景と別レイヤーにしています。原本から `apple-touch-icon.png`、`icon-192.png`、`icon-512.png` を書き出し、maskable 版の `icon-maskable-512.png` は五筒を中央に縮小して書き出しています。 |
| `favicon-source.png` | 五筒の輪郭・配色・配置を `favicon.svg` の図形に起こし、`favicon.ico` にその 16・32 px 版を収録しています。 |

上記の画像は、ゲーム内の牌 SVG 34 点とは別素材です。牌 SVG に関する CC0-1.0 と Arphic Public License の適用範囲は、上記の各牌の項に記載のとおりです。
