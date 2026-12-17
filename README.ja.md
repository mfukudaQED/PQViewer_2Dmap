# PQViewer (2Dmap)

[English](README.md)

独立した二次元科学可視化Viewer。DAT/TXT/CSV/TSV/Matrix/Field2D JSON、カラーマップ・等高線、ベクトル・対称テンソル、原子overlay、Multiplot、MathJax、PNG・ハイブリッドPDFに対応。

![M2プレビュー](docs/images/m2-preview.png)

## 起動

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

http://localhost:8000/ を開く。Demoではscalar、contour、vector、tensor、multiplotの5種を選択。Openでデータを読み込む。Plot Managerで追加・複製・削除・選択、列数と間隔を調整。右上の歯車でControl Panelを開閉、Ctrl/Cmd＋歯車で別窓化。Basic / Advanced / Expertは設定の表示のみを切り替える。虫眼鏡で全レベルの検索、名称前の+/−で折りたたむ。

Dataのformatを指定する。XYZは座標と値、vectorは座標とvx,vy、tensorは座標とTxx,Txy,Tyy（対称2D）。それぞれユークリッドノルム、フロベニウスノルムをmap表示。欠損はmask、0は有効値。Matrixは起点・刻みを指定。非等間隔/散在点は未対応。CSV出力は描画対象のスカラー値であり、元の全ベクトル/テンソル成分ではない。

共有軸は格子全体の範囲、自由アスペクト（共有中のパン/ズーム無効）。共有色域は同じ物理量・単位・正規化で、最初のplotのpaletteと全範囲を使う。Configは既に読み込まれたplot構成の設定・注釈・マークを保存し、元データは含まない。

Revision 03ではX/Yラベル・目盛りの個別表示、主/補助目盛りの間隔・長さ・向き・上右辺、混在TeX、Math Scale、主/Glyphカラーバーの独立した形状・数値書式・フォント、Title/Panel label設定、Text Boxのドラッグ移動・回転・拡縮を追加。新規図は内向きticksが初期値。旧Configの従来設定を補完し、選択枠・操作ハンドルは出力に含めない。

Revision 04–05はFigure・配置・縦横gap、Grid/座標ゼロ線、背景/テーマ/UIフォント、軸別/矩形Zoom、Crosshair、Help/Guide、複数データセット、限定Command、数式Field生成・変換、Style保存、Playback・連番PNGを追加。TeXの\\AA表示を修正。Revision 06でX/Y独立対数軸（底>1）、正座標範囲、逆写像補間、等高線の適応投影、GlyphのJacobian方向変換を追加。色のlog正規化とは独立。物理値とmaskを保持し、対数軸ではFree aspectを使用、Linear復帰時にEqual設定を復元する。元数値はConfigに含めず、変換は独立スカラーFieldとしてmaskを保持し、出力量名・単位を指定する。

Revision 07では主Colorbarの縦ラベル（ylabelと同じ回転）、横・縦位置スライダー（自動配置から±40 px）、Glyph Colorbarの独立した左右配置を追加。当時は両Colorbarの初期サイズをxlabelと同じに設定し、主Colorbarのtickを内向きにした。旧Configの明示値を維持し、旧共通sideはGlyph側にも継承。Demoは欠損のない正方格子を使用する。単独のÅ/Å・TeXのangstrom単位を隣接する通常文字と同じフォントで表示し、開き括弧直後の余分な空白を除く。数式全体に含まれる場合はMathJaxを維持。狭いplotで両側Colorbarや大きな文字を使用する場合はFigure幅の調整が必要な場合がある。

Revision 08ではControl Panelのヘッダー・詳細度・展開検索欄をスクロール領域上部に固定（右・下・別窓・タッチ）。主Colorbarラベルは左−90°・右＋90°、両Colorbarのラベル/tick初期サイズは軸tickと同じ18 px（4項目は個別調整）。ContourはPQViewer Lineと同じ9線種・プレビュー付き選択・width/dash/gap/dot設定を備え、連続した同一等高値の線分を連結して画面・PNG・ベクトルPDFで描く。旧Config/Styleに新しい長さ設定がない場合は従来の破線パターンを補完する。

PDFはmap/colorbarをラスター、等高線・glyph・軸・文字・MathJax数式をベクトルとして保持する。ページ幅mm、画素寸法を指定できる。通常文字はPDF標準フォント、任意Unicode文字/埋込フォントは未保証。SVGファイル出力なし。

v0.3.0 (M3c)。PC Chromium・タッチエミュレーション・別窓確認済み。実機iOS/Safari・上限負荷は未検証。ライブ連携は対応3DXRを使用。2Dmap単独のCube/FieldCube読込、双方向選択同期は未対応。

GitHub Pagesは公開用mainをpush後、Settings → Pages → GitHub Actionsを選択し、既存Deploy PQViewer 2Dmapを実行する。

[ライセンス](LICENSE) · [第三者通知](THIRD_PARTY_NOTICES.md)

## ライブ断面連携・ベクトル／テンソル表示

2Dmap単独でもカラーマップ成分を選び、glyphとは独立に設定可能。ベクトルの長さは大きさ比例／一定長、色は大きさ／固定色を選択できる。対応3DXR plugin-preview-v2-09のSliceからShow alongside 3DまたはOpen linked 2D plotを選ぶと、同一originの2Dmapが中間Field2D JSONなしで断面を受信し、作図設定を保持して追従する。本解像度確定後にPNG/PDF/CSV出力可能。Cube/FieldCube自体の読込は3DXR側で行う。モバイル実機・XRでの連携は未確認。
