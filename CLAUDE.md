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
     (今はアプリでは使っていないが、いつ追加された予定か分かるように記録しておく)
   - type: live / tv / radio / release / event / other
   - date は YYYY-MM-DD。日付が特定できない予定は入れない。推測で作らない
   - id は `sha1("artistId|type|date|title")` の先頭12桁(scripts/update.mjs と同じ)
   - 過去の予定は120日分まで残してよい。`updatedAt` と `status[artistId].checkedAt` を更新
   - **抽選・チケットの受付期間**は `docs/data/events.json` の `tickets` に入れる(アプリは受付期間中、起動のたびに一覧を出す)
     - 形式: `{id, artistId, name, target, start, startTime, end, endTime, detail, url, addedAt}`
       - name: 受付の名前(例「FC1次先行」「オフィシャル抽選先行」)、target: 対象の公演・イベント名(日程・会場も短く)
       - start / end は YYYY-MM-DD、startTime / endTime は「18:00」「23:59」など(不明なら空文字)、url は受付の詳細が書かれたページ
       - id は `sha1("artistId|ticket|start|name+target")` の先頭12桁
     - **受付開始日と締切日の両方がページに書かれているものだけ**入れる。片方しか分からないものは入れない。推測で作らない
     - 受付期間は一覧ページではなくニュースの詳細ページにだけ書かれていることが多い。「受付」「先行」「抽選」「チケット」を含む
       お知らせは詳細ページも読む(例: `curl -sL -A "<scripts/update.mjs の USER_AGENT>" <URL>`)
     - FC 限定の受付も入れてよい(会員向けかどうかは detail に書く)。一般発売(先着)は入れない
     - ライブ以外のイベント(生誕祭・ファンミーティングなど)の抽選も入れる
     - 締切から30日以上たったものは消してよい
3. `docs/sw.js` は変更不要(データはネットワーク優先で読む)。アプリ本体を変えたときだけ `VERSION` を上げる
4. コミットして push → 1〜2分で Pages に反映

## サイトごとの注意
- CUTIE STREET(cutiestreet.asobisystem.com): スケジュール一覧は今月分しか出ないので、翌月以降は
  `https://cutiestreet.asobisystem.com/live_information/schedule/list/?viewMode=default&year=YYYY&month=MM` を半年先まで読む。
  時間・会場は `live_information/detail/<番号>` に、受付期間は `news/detail/<番号>` のお知らせに書かれている
- マルシィ(marcy-official.com): CUTIE STREET と同じ仕組み。翌月以降は
  `https://marcy-official.com/live_information/schedule/list/?viewMode=default&year=YYYY&month=MM` を半年先まで読む。
  会場は `live_information/detail/<番号>`、ツアー日程・受付期間は `news/detail/<番号>` に書かれている
- SUPER BEAVER(sp.super-beaver.com): ライブは `https://sp.super-beaver.com/live_information/list/?limit=100&range=future&sort=asc` で全件出る。
  時間は `live_information/detail/<番号>`。受付期間は `news/detail/<番号>` やツアー特設ページ(`feature/tour....`)、観覧募集は「友の会NEWS」(`news/list/14`)

## アーティストの追加
`docs/data/artists.json` に `{ "id", "name", "url" }` を追加。トップから辿れない予定ページは `extraUrls` に入れる。
