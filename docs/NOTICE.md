# Mahjong5 牌画像 — 素材の出典と権利（最終採用版・2026-12-03）

## 萬子・字牌（白を除く）

- 書体: AR PL KaitiM Big5（文鼎 PL 中楷）、Version 2.10
- Copyright (c) 1994-1999, Arphic Technology Co., Ltd.
- ライセンス: Arphic Public License (Arphic-1999)
- 参照: https://packages.debian.org/trixie/fonts/fonts-arphic-bkai00mp
- ライセンス原文: 同梱の [ARPHICPL.TXT](licenses/ARPHICPL.TXT)（使用したフォントの name table の license description からそのまま抽出したもの）。
- 変更: 2026-12-02 にグリフを SVG パスへ変換、中心揃え、拡大縮小、同色の輪郭追加（v2 では太さ・文字間隔・字牌の拡大率を調整）、配色と共通牌枠の追加。各 SVG の desc にも明記。
- 対象: man1–9.svg、ji1–5.svg、ji7.svg の 15 種。萬子の編集原本 `src/tiles/man-tiles.mjs` にも同じライセンスを適用する。
- フォントファイルは同梱しない。SVG は外部フォント不要。上記の公開パッケージから元フォントを入手できる。
- 単なる図版かフォントの派生物かの解釈に依存せず、保守的に上記 SVG は Arphic Public License の条件で提供する。公開リポジトリにもライセンス本文と変更表示を維持する。全牌を一律 CC0 としない。

## 筒子・索子・白

- 対象: pin1–9.svg、sou1–9.svg、ji6.svg（白）の 19 種。
- ChatGPT による幾何学形状・独自パスの設計。麻雀豆腐、FluffyStuff のファイルや既存牌画像のトレースは使用していない。
- 一般的な日本式牌の配置と配色を参考にした。
- ライセンス: [CC0 1.0 Universal（CC0-1.0）](https://creativecommons.org/publicdomain/zero/1.0/legalcode)。プロジェクト管理者が保有する権利の範囲で、この 19 種に適用する。第三者の権利やアプリ本体は適用対象外。
- ライセンス原文: 同梱の [CC0-1.0.txt](licenses/CC0-1.0.txt)。

## ファイル対応

66 × 90、既存ファイル名を維持。ji1–7 は東、南、西、北、發、白、中の順。

## 採用素材と変更

- 萬子・索子・字牌は [オリジナル v2 ZIP](https://github.com/akiplaylab/mahjong5/issues/32#issuecomment-7348103824) に収録された SVG を使用。
- 二筒〜九筒は [筒子 v4 ZIP](https://github.com/akiplaylab/mahjong5/issues/32#issuecomment-7351035234) に収録された SVG を使用。
- 一筒は [Issue #30 の確定済み v5 SVG](https://github.com/akiplaylab/mahjong5/issues/30) を使用。v4 の外径と中央配置を維持し、内側のリングを微調整。
- 二索〜九索 F：竹の形と配置調整。
- 一索 I：扇状の尾羽と目玉模様。
- 萬子・字牌 K：既存の Arphic グリフを太くし、萬子の上下間隔と字牌の大きさを調整。白は変更なし。
- 2026-12-17: 萬子の牌枠・「萬」・漢数字の配置を共通化。「萬」の中心 Y を 60.5 に統一し、漢数字は原則として従来の中心 Y = 23 を維持。すべての漢数字に共通の下端制限 Y = 38.7 を適用し、九萬の個別補正を解消。独立した SVG 9 枚を生成する方式に変更。
- 個別補正: ji5.svg: scale reduced to 0.061400 to fit

## 共有画像とアプリアイコン

- `ogp.png` は [Issue #95 の採用済み画像](https://github.com/akiplaylab/mahjong5/blob/571ab1c7b098180590769f216a1446023718e2e9/public/ogp.png)です。Issue #23 の承認済み画像を元に、紹介文を「5枚から遊ぶ麻雀」に更新し、縦横比を保ったまま 1200 × 630 px に調整した PNG に差し替えました。
- アプリアイコンは [Issue #74 の承認デザイン仕様](https://github.com/akiplaylab/mahjong5/issues/74)に基づき、`assets/icon.svg` に白背景と五筒をベクター図形で作成しています。この原本から Apple Touch Icon、PWA 用の通常・maskable PNG、SVG・ICO favicon を生成しています。

上記の画像は、ゲーム内の牌 SVG 34 点とは別素材です。牌 SVG に関する CC0-1.0 と Arphic Public License の適用範囲は、上記の各牌の項に記載のとおりです。

本番・PR プレビューでは、この通知と両ライセンス原文をゲームと同じディレクトリに同梱します。
