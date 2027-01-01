# 出演者の画像

動画に出る人の画像を置く場所です。公開リポジトリなので、画像はコミットされません（`.gitignore` で除外）。

- `desk.png` … 机の前に座った 16:9 の画像。話す映像を作るときの見た目の基準で、映像がまだないときの仮の絵にも使う。
- 手元にないときは、Skill の `config.json`（ここに `video/config.json` があればそちら）の `presenter.higgsfieldId` の生成結果を Higgsfield からダウンロードして置く。
- 出演者を変えるときは、新しい画像から同じ構図の画像を作り、`video/config.json` の `presenter.higgsfieldId` に新しいIDを書く。
