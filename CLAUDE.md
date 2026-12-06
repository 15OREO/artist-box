# ARTIST BOX(出演まとめ) — Claude向けメモ

公開URL: https://15oreo.github.io/artist-box/ (GitHub Pages, main ブランチの `docs/`)

## 予定の更新は手動(Claudeが行う)
Claude APIキーは使わない方針。GitHub Actions の `update-schedule` は無効化済み(有効化しないこと)。
「予定を更新して」と頼まれたら:

1. `npm install`(初回のみ)→ `node scripts/dump-pages.mjs pages.txt` で全サイトの本文を取得
   - 1組だけなら `node scripts/dump-pages.mjs pages.txt <artistId>`
   - `pages.txt` は大きいので、`######## ` の見出し行で区切って一覧・スケジュールのページから読む
2. ページに書かれた予定だけを `docs/data/events.json` の `events` に反映する
   - 形式: `{id, artistId, type, title, date, endDate, time, venue, detail, url, addedAt}`
   - `addedAt` は予定を初めて追加した日時(ISO 形式、例 `2026-12-13T00:00:00.000Z`)。**新しく追加する予定には必ず付ける**。既存の予定を修正するときは元の値を変えない
     (アプリはこれを見て「前回開いた後に追加されたライブ」を起動時に一覧表示する)
   - type: live / tv / radio / release / event / other
   - date は YYYY-MM-DD。日付が特定できない予定は入れない。推測で作らない
   - id は `sha1("artistId|type|date|title")` の先頭12桁(scripts/update.mjs と同じ)
   - 過去の予定は120日分まで残してよい。`updatedAt` と `status[artistId].checkedAt` を更新
3. `docs/sw.js` は変更不要(データはネットワーク優先で読む)。アプリ本体を変えたときだけ `VERSION` を上げる
4. コミットして push → 1〜2分で Pages に反映

## アーティストの追加
`docs/data/artists.json` に `{ "id", "name", "url" }` を追加。トップから辿れない予定ページは `extraUrls` に入れる。
