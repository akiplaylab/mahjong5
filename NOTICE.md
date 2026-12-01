# 牌画像の出典

- 作者は FluffyStuff です。
- 取得元は [riichi-mahjong-tiles の Regular ディレクトリ](https://github.com/FluffyStuff/riichi-mahjong-tiles/tree/26e127ba2117f45cdce5ea0225748cc0cfad3169/Regular) です。
- 固定コミットは `26e127ba2117f45cdce5ea0225748cc0cfad3169` です。
- ライセンスは [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) です。[上流のライセンス宣言](https://github.com/FluffyStuff/riichi-mahjong-tiles/blob/26e127ba2117f45cdce5ea0225748cc0cfad3169/LICENSE.md)を参照してください。
- 採用範囲は通常色 SVG の萬子・筒子・索子の各 1〜9 と字牌 7 種類です。

未加工の正本は上流のファイル名のまま `assets-src/tiles/` に、配布用は Mahjong5 のファイル名で `src/tiles/` に配置しています。数牌のファイル名は `Man1.svg` → `man1.svg` のように小文字にします。字牌は `Ton`、`Nan`、`Shaa`、`Pei`、`Hatsu`、`Haku`、`Chun` の順に `ji1.svg`〜`ji7.svg` に対応します。白（`ji6.svg`）は図柄が空の `Haku.svg` を使用しています。

配布用 SVG は、正本のルート要素の幅と高さを `66` と `90` に変更し、`viewBox="0 0 300 400"` に `preserveAspectRatio="none"` を併記しています。白地と枠は、`</metadata>` の直後、図柄より手前に次の要素を追加して再現できます。図柄のパスと座標は上流のままです。

```svg
<rect x="2" y="2" width="296" height="396" rx="14" fill="#fff" stroke="#8f8f8f" stroke-width="4" />
```

縁に近い図柄にも余白を確保するため、続く図柄レイヤー全体を `<g transform="translate(15 20) scale(.9)">` で囲み、牌面の中央を基準に 90% に縮小しています。
