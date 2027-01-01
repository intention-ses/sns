# project.json の書き方

```json
{ "title": "動画の題名", "config": {}, "scenes": [ … ] }
```

`config` には、`config.json` の項目のうち、この動画だけ変えたいものを書く。見本は `examples/sample/project.json`。

## どの場面にも書けるもの
| 項目 | 意味 |
|---|---|
| `id` | 英数字の名前。重複不可 |
| `type` | 下の8種類 |
| `lines` | 読み上げる文。1文ずつ。`"文"` か `{ "text": "文", "say": "読み方", "gap": 0.6 }` |
| `chapter` | 左上の見出し。`{ "no": 1, "title": "…" }`。番号なしも可 |
| `duration` | 最低の長さ（秒）。声がない場面では必須 |

- `[[語句]]` は字幕で黄色になる。読み上げには影響しない。
- `say` は読み間違いを直すときだけ使う。字幕は `text` のまま。声の原稿に出るので、変えたら音声も作り直しになる。
- `heading` などの見出しでは `==黄色マーカー==`、`**青字**`、`\n` で改行。

## 出す時刻 `at` / `until`
- `"1"` … 2行目（行番号は0から）を読み始めるとき
- `"1:献立表"` … 2行目で「献立表」と言うとき
- その語句が文にないとエラーになる。台本を直したら `at` も直す。

## 場面の種類
**presenter** 出演者が話す。`action` に表情と手の動きを書く（話す映像を作るときの指示になる）。
`overlays`: `{ "side": "left|right", "at": "…", "until": "…" }` に、画像なら `src`（`hot: true` で緑枠）、カードなら `icon` `title` `text` `items`。
`action` の手の向きは画面から見た左右で書く。

**diagram** カードを横に並べる。`items`: `{ "icon" か "src", "title", "text", "at", "hot": true }`。間に `{ "arrow": true }` で矢印。

**compare** 左（灰色・×）と右（青・✓）で比べる。`left` / `right`: `{ "title", "at", "items": [{ "text", "at" }] }`

**prompt** AIへの入力画面。`prompt` を1文字ずつ打ち、送信を押す。`app` 画面の名前、`theme: "dark"`、`reply: { "text", "at" }`。長い文は `duration` を「文字数÷28＋3秒」以上にする。

**media** 操作画面の画像か録画。`src`、`boxes: [{ "x","y","w","h","at","until" }]`（赤枠。画面に対する%）、`zoom: [{ "at","scale","x","y" }]`（画像だけ。中心を%で）、`note: { "text","at" }`。録画は `from`（開始秒）と `speed`（倍速）も使える。

**html** 自由に作る画面。`src` にHTMLの断片、要素に `data-at="名前"`、`times: { "名前": "1" }` で登場時刻。

**list** 番号つき一覧。`items: [{ "text", "at" }]`、`columns`（既定2）。

**endcard** `heading`、`text`、`duration`。

`caution` … 右下の小さな注意書き（`media` と `html`）。作った画面を見せるときは必ず「※画面はイメージです」を入れる。

アイコンは lucide.dev の名前（`camera`、`calendar-days`、`message-circle-more` など）。
