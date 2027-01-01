---
name: kaisetsu-video
description: 台本から、出演者が話す冒頭と締め＋図解の解説動画（横型16:9・日本語字幕つき）を作る。ユーザーが台本を渡して「動画にして」と頼んだとき、既存の動画の直しを頼んだとき、ElevenLabsの音声を添付してきたときに使う。
---

# 台本から解説動画を作る

作業場所は `video/`。動画の型は `video/STYLE.md`、`project.json` の書き方は `video/SCENES.md`、完成形の見本は `video/projects/sample/`。作る前に3つとも読む。

## 決まっていること
- 声は ElevenLabs の Maya だけ。ユーザーがサイトの「テキスト読み上げ」で作った音声ファイルを使う。APIキーを頼まない。Higgsfield などほかの声で代用しない。
- Higgsfield は、出演者が話す映像（`presenter` の場面）にだけ使う。図解、字幕、BGM、書き出しは `video/tools` で作る。
- 公開リポジトリなので、出演者の画像、音声、完成した動画はコミットしない。

## 1. 準備
```bash
cd video && npm ci
```
`video/presenter/desk.png` がなければ、`config.json` の `presenter.higgsfieldId` を Higgsfield の `jobs_wait` に渡し、`result_url` を `desk.png` として保存する。

## 2. 台本を場面に分ける
1. `projects/<英数字の名前>/script.md` に台本を原文のまま保存する。
2. `STYLE.md` の構成に当てはめて `project.json` を書く。
   - 文は台本どおりに使う。長い文を2つに切る、読みを `say` で補う、までは行ってよい。言い回しや事実を変えたいとき、型に足りない部分（冒頭の問いかけ、締めなど）を足すときは、案を見せて確認する。
   - 冒頭と締めは `presenter`。本編は `prompt`、`media`、`diagram`、`compare`、`list` を使い分け、同じ見た目を3つ続けない。
   - 操作画面はユーザーのスクリーンショットか録画を `assets/` に置いて `media` で使う。ない場面は図解にする。実在サービスの画面を作って本物のように見せない。作った画面には `caution: "※画面はイメージです"` を入れる。
3. 素材があると良くなる場面は、どの場面に何がほしいかを短く伝える。なくても先へ進める。

## 3. 見た目の確認（声なし）
```bash
node tools/build.mjs check <名前>
node tools/build.mjs render <名前> --mock
```
`build/shot_*.png` を見て、はみ出し、重なり、登場の順番を直す。確認用の動画 `out/<名前>_mock.mp4` を送る。

## 4. 声をもらう
```bash
node tools/build.mjs script <名前>
```
`voice/01.txt` … の中身を、コードブロックでそのまま渡して次を頼む。
- ElevenLabs の「テキスト読み上げ」に貼り、声は Maya で生成する。改行は消さない。
- ダウンロードした音声をこのチャットに添付する。複数あれば番号順に。

音声がそろうまで話す映像は作らない（音声の長さで費用と映像が決まるため）。

## 5. 声を区切る
添付された音声を `voice/01.mp3`（番号は原稿と同じ）に置く。
```bash
node tools/build.mjs voice <名前>
```
- 文ごとの秒数と、予想に対する読みの長さ（%）が出る。75% 未満か 130% を超える文は、区切りのずれ、読み飛ばし、読み間違いを疑う。
- 読みの確認には、Higgsfield の `sandbox_exec` に faster-whisper を入れて聞き取らせる。読み間違いがあれば `say` を直し、その番号の原稿だけ作り直してもらう。
- `clips/<場面>_<番号>.wav` が話す映像用の音声（1本4〜28秒）。

## 6. 話す映像を作る（Higgsfield）
1. `clips/*.wav` を `media_upload` → `curl -X PUT` → `media_confirm` でアップロードする。
2. `estimate_video_cost` で費用を出し、合計をユーザーに伝えて了承を得る。目安は1080pで1秒 約8クレジット、720pで約4。
3. 1本ずつ `generate_video`。
   - `model: "intone"`, `resolution: "1080p"`, `aspect_ratio: "16:9"`
   - `medias`: `character_images` に `presenter.higgsfieldId`、`audio_references` にその音声
   - `prompt`: 下の共通文に、場面の `action` のうちその音声にあたる部分を英語で続ける

   > Locked-off static camera, eye-level medium shot. The woman sits behind a light wood desk in a black office chair against a plain light gray wall, with empty space on both sides of her. Hands rest folded on the desk. She speaks natural Japanese straight to the camera with a warm, calm smile and small nods. Only small, slow hand gestures. No camera movement, no cuts, no on-screen text, no music.
4. できた映像を `clips/<同じ名前>.mp4` に保存する。ジョブIDは `projects/<名前>/clips.json` に `{ "opening_1": "…" }` の形で残し、次回は作り直さずに取り直す。
5. 何コマか取り出して、顔と服が `desk.png` と同じか、手や口が崩れていないか、左右に画像を出す余白があるかを見る。崩れていたら、その1本だけ作り直す（費用がかかることを伝える）。

## 7. 仕上げ
```bash
node tools/build.mjs render <名前>
```
- 場面ごとに保存されるので、2回目からは直した場面だけ作り直される。
- `build/shot_*.png` と、冒頭・締めの映像を確認する。音量は -14 LUFS 前後、最大 -1 dBTP 以下。「注意」の行が出たら直す。
- `out/<名前>.mp4` を送る。コミットするのは `script.md`、`project.json`、`clips.json`、公開してよい `assets/` だけ。

## 直しを頼まれたとき
- 見た目や字幕の色だけ: `project.json` を直して `render`。声も話す映像もそのまま使える。
- 文を変えた: `script` で原稿を出し直し、その番号の音声をもらう。`presenter` の文が変わったら、その映像も作り直す。
- チャンネル名: `config.json` の `channel.name`（空なら右上の帯は出ない）。`accent` は色を変える文字。
