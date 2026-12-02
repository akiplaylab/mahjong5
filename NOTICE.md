# Mahjong5 牌画像 — 素材の出典と権利（初版・2026-12-02）

## 萬子・字牌（白を除く）

- 書体: AR PL KaitiM Big5（文鼎 PL 中楷）、Version 2.10
- Copyright (c) 1994-1999, Arphic Technology Co., Ltd.
- ライセンス: Arphic Public License (Arphic-1999)
- 参照: https://packages.debian.org/trixie/fonts/fonts-arphic-bkai00mp
- ライセンス原文: 同梱 `ARPHICPL.TXT`（使用したフォントの name table の license description からそのまま抽出したもの）。
- 変更: 2026-12-02 にグリフを SVG パスへ変換、中心揃え、拡大縮小、細い同色の輪郭追加、配色と共通牌枠の追加。各 SVG の desc にも明記。
- 対象: man1–9.svg、ji1–5.svg、ji7.svg。
- フォントファイルは同梱しない。SVG は外部フォント不要。上記の公開パッケージから元フォントを入手できる。
- 単なる図版かフォントの派生物かの解釈に依存せず、保守的に上記 SVG は Arphic Public License の条件で提供する。公開リポジトリにもライセンス本文と変更表示を維持する。全牌を一律 CC0 としない。

## 筒子・索子・白

- 対象: pin1–9.svg、sou1–9.svg、ji6.svg。
- ChatGPT による幾何学形状・独自パスの設計。麻雀豆腐、FluffyStuff のファイルや既存牌画像のトレースは使用していない。
- 一般的な日本式牌の配置と配色を参考にした。
- CC0 1.0 は候補。公開時の正式なライセンス指定はプロジェクト管理者が決定する。

## ファイル対応

66 × 90、既存ファイル名を維持。ji1–7 は東、南、西、北、發、白、中の順。
この ZIP は新規素材の確認・差し替え用。旧素材の Git 履歴や既存のアイコン等は変更していない。
