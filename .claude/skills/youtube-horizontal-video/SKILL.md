---
name: youtube-horizontal-video
description: 台本から、YouTube用の横型動画（16:9・1920×1080）を作る。女性の出演者が冒頭と締めで話し、本編は図解・操作画面・日本語字幕・ナレーションで進む解説動画の型。「この台本で動画を作って」「YouTube動画にして」「横型の動画を作りたい」「解説動画を作って」と頼まれたとき、台本だけが貼られて動画化を求められたとき、この型で作った動画の文言・図・字幕・チャンネル名を直すとき、ElevenLabsで作った音声が添付されて続きを進めるときは、必ずこのSkillを使う。縦型のショート、リール、TikTok用の動画には使わない。
compatibility: Node.js 22以上、ffmpeg、Playwright（Chromium）、Higgsfieldコネクタ（出演者が話す映像だけに使用）
---

# 台本からYouTube用の横型動画を作る

ユーザーが用意するのは「台本」と「ElevenLabsで作った音声」だけ。場面分け、図解、字幕、BGM、話す映像、書き出しはこちらで行う。

作る前に読むもの
- `references/style.md` … 動画の型（構成、話し方、画面、字幕）
- `references/scenes.md` … `project.json` の書き方
- `examples/sample/` … 台本と `project.json` の完成形

## 決まっていること
- 声は ElevenLabs の Maya だけ。ユーザーがサイトの「テキスト読み上げ」で作った音声ファイルを使う。APIキーは頼まない（ユーザーがこの方法を選んだ）。ほかの音声で代用しない。
- Higgsfield は、出演者が口を動かして話す映像（`presenter` の場面）にだけ使う。それ以外は `scripts/` の道具で作れるので、費用がかからない。
- 出演者の画像、音声、完成した動画はコミットしない。公開リポジトリに入ると消しきれないため。

## 1. 準備
道具（このSkillのフォルダ）と、作業フォルダ（動画ごとのデータ）は分ける。作業フォルダは、リポジトリの中なら `video/`、それ以外なら今いる場所に `video/` を作る。

```
video/
├── config.json          この人の設定。変えたい項目だけ書く（例: {"channel":{"name":"…"}}）。なくてもよい
├── presenter/desk.png   出演者の画像（コミットしない）
└── projects/<英数字の名前>/   動画1本ぶん
```

1. このSkillのフォルダで `npm ci` を実行する（最初の1回）。書き込めない場所なら、フォルダごと書き込める場所へコピーして使う。
2. `video/presenter/desk.png` がなければ、`config.json` の `presenter.higgsfieldId` を Higgsfield の `jobs_wait` に渡し、`result_url` をダウンロードして置く。
3. 接続先が拒否されたら、`upload.higgsfield.ai` と、`result_url` のホストをネットワークの許可に加えてもらう。

以下の `build.mjs` は、このSkillの `scripts/build.mjs` のフルパスで呼ぶ。`<project>` は動画1本ぶんのフォルダ。

## 2. 台本を場面に分ける
1. `script.md` に台本を原文のまま保存する。
2. `references/style.md` の構成に当てはめて `project.json` を書く。
   - 文は台本どおりに使う。長い文を2つに切る、読みを `say` で補う、までは行ってよい。言い回しや事実を変えたいとき、型に足りない部分（冒頭の問いかけ、締めなど）を足すときは、案を見せて確認する。台本はユーザーの言葉だから。
   - 冒頭と締めは `presenter`。本編は `prompt`、`media`、`diagram`、`compare`、`list` を使い分け、同じ見た目を3つ続けない。
   - 操作画面は、ユーザーのスクリーンショットか録画を `assets/` に置いて `media` で使う。ない場面は図解にする。実在サービスの画面を作って本物のように見せない。作った画面には `caution: "※画面はイメージです"` を入れる。
3. 素材があると良くなる場面は、どの場面に何がほしいかを短く伝える。なくても先へ進める。

## 3. 見た目の確認（声なし）
```bash
node build.mjs check <project>
node build.mjs render <project> --mock
```
`build/shot_*.png` を見て、はみ出し、重なり、登場の順番を直す。確認用の動画 `out/<名前>_mock.mp4` を送る。

## 4. 声をもらう
```bash
node build.mjs script <project>
```
`voice/01.txt` … の中身を、コードブロックでそのまま渡して次を頼む。
- ElevenLabs の「テキスト読み上げ」に貼り、声は Maya で生成する。改行は消さない（文の切れ目を見つける手がかりになる）。
- ダウンロードした音声をこのチャットに添付する。複数あれば番号順に。

話す映像の見込み費用（手順6の目安）も、このとき一緒に伝えて、作ってよいか聞いておく。音声がそろうまで話す映像は作らない。音声の長さで費用と口の動きが決まるため。

## 5. 声を区切る
添付された音声を `voice/01.mp3`（番号は原稿と同じ）に置く。
```bash
node build.mjs voice <project>
```
- 文ごとの秒数と、予想に対する読みの長さ（%）が出る。75%未満か130%を超える文は、区切りのずれ、読み飛ばし、読み間違いを疑う。
- 読みの確認には、Higgsfield の `sandbox_exec` にある faster-whisper で聞き取らせる。聞き取り側の間違いもあるので、怪しい文だけユーザーに聞いてもらう。読み間違いなら `say` を直し、その番号の原稿だけ作り直してもらう。
- `clips/<場面>_<番号>.wav` が話す映像用の音声になる（1本4〜28秒）。

## 6. 話す映像を作る（Higgsfield）
1. `clips/*.wav` を `media_upload` → `curl -X PUT` → `media_confirm` でアップロードする。
2. `estimate_video_cost` で費用を出す。目安は1080pで1秒あたり約8クレジット、720pで約4。了承がまだなら、合計を伝えて了承を得てから作る。
3. 1本ずつ `generate_video` で作る。
   - `model: "intone"`、`resolution: "1080p"`（ユーザーが720pを選んだら720p）、`aspect_ratio: "16:9"`
   - `medias`: `character_images` に `presenter.higgsfieldId`、`audio_references` にその音声
   - `prompt`: 下の共通文に、場面の `action` のうちその音声にあたる部分を英語で続ける

   > Locked-off static camera, eye-level medium shot. The woman sits behind a light wood desk in a black office chair against a plain light gray wall, with empty space on both sides of her. Hands rest folded on the desk. She speaks natural Japanese straight to the camera with a warm, calm smile and small nods. Only small, slow hand gestures. No camera movement, no cuts, no on-screen text, no music.
4. できた映像を `clips/<同じ名前>.mp4` に保存する。ジョブIDは `clips.json` に `{ "opening_1": "…" }` の形で残す。作業環境が消えても、作り直さずに取り直せる。
5. 何コマか取り出して、顔と服が `desk.png` と同じか、手や口が崩れていないか、左右に画像を出す余白があるかを見る。崩れていたら、その1本だけ作り直す（追加の費用を伝える）。

## 7. 仕上げ
```bash
node build.mjs render <project>
```
- 場面ごとに保存されるので、2回目からは直した場面だけ作り直される。
- `build/shot_*.png` と、冒頭・締めの映像を確認する。音量は -14 LUFS 前後、最大 -1 dBTP 以下。「注意」の行が出たら直す。
- `out/<名前>.mp4` を送る。コミットするのは `script.md`、`project.json`、`clips.json`、公開してよい `assets/` だけ。

## 直しを頼まれたとき
| 直すもの | すること |
|---|---|
| 図、字幕の色、見出し | `project.json` を直して `render`。声も話す映像もそのまま使える |
| 読み上げる文 | `script` で原稿を出し直し、その番号の音声をもらう。`presenter` の文なら、その映像も作り直す |
| チャンネル名 | `video/config.json` の `channel.name`（空なら右上の帯は出ない）。`accent` は色を変える文字 |
| BGM | `video/` に音源を置き、`video/config.json` の `audio.bgm` にファイル名を書く。利用条件をユーザーに確認する |
| 出演者 | 下の「出演者を変える」 |

## 出演者を変える
1. 新しい人の画像を Higgsfield にアップロードする。実在の人なら、本人の許可があるかを確認する。
2. `generate_image`（`model: "auto"`、`aspect_ratio: "16:9"`、`resolution: "2k"`、`image_references` にその画像）で机の前の画像を作る。顔、髪、服は元の画像と同じ。正面、目線はカメラ、机の上で手を組む。頭から机まで入り、幅の中央45%に収まり、左右は無地の明るいグレーの壁だけ。文字や小物はなし。
3. ユーザーに見てもらい、よければ `video/presenter/desk.png` に保存して、ジョブIDを `video/config.json` の `presenter.higgsfieldId` に書く。
