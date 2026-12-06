# ARTIST BOX(出演まとめ PWA)

アーティスト公式サイトから、ライブ・テレビ・ラジオ・リリース・イベントの予定を集めて一覧で見るアプリ。

## しくみ
- `docs/` … アプリ本体(GitHub Pages で公開し、スマホのホーム画面に追加して使う)
- `docs/data/artists.json` … 対象アーティストの一覧(`id` / `name` / `url` / 任意で `extraUrls`)
- `docs/data/events.json` … 集めた予定(自動更新)
- `scripts/update.mjs` … 公式サイトを読み、Claude で予定を抜き出して `events.json` を更新
- `.github/workflows/update.yml` … 毎朝6時(日本時間)に `update.mjs` を自動実行

## 予定の更新(現在の運用)
APIキーは使わず、Claude に「予定を更新して」と頼んで手動で更新する(手順は `CLAUDE.md`)。
毎朝の自動更新(`update-schedule`)は無効にしてある。APIキーを使う運用に戻すときは、
Secrets に `ANTHROPIC_API_KEY` を登録し、Actions タブでこのワークフローを有効にする。

公開URL: https://15oreo.github.io/artist-box/

## 公開の手順(初回だけ・実施済み)
1. GitHub にリポジトリを作ってこのフォルダを push
2. Settings → Secrets and variables → Actions に `ANTHROPIC_API_KEY` を登録
3. Settings → Pages で「Deploy from a branch」「main」「/docs」を選ぶ
4. Actions タブで `update-schedule` を手動実行して動作確認
5. スマホで Pages の URL を開き、「ホーム画面に追加」

## 手元で確認
```
npm install
npm run serve      # http://localhost:8080
npm run update     # 予定を取得(要 `ant auth login` または ANTHROPIC_API_KEY)
```
