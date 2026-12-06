// 手動更新用: 各アーティストの公式サイトを読み、本文を1つのテキストファイルにまとめる(AIは使わない)
// 使い方: node scripts/dump-pages.mjs [出力先=pages.txt] [artistId]
import { readFile, writeFile } from "node:fs/promises";
import { collectPages } from "./update.mjs";

const out = process.argv[2] || "pages.txt";
const only = process.argv[3];
const artists = JSON.parse(await readFile(new URL("../docs/data/artists.json", import.meta.url), "utf8"));

let text = "";
for (const a of artists.filter((x) => !only || x.id === only)) {
  console.log(`▶ ${a.name}`);
  try {
    for (const p of await collectPages(a)) text += `\n\n######## ${a.id} | ${p.url}\n${p.text}`;
  } catch (err) {
    console.warn(`  失敗: ${err.message}`);
    text += `\n\n######## ${a.id} | 取得失敗: ${err.message}\n`;
  }
}
await writeFile(out, text);
console.log(`保存しました: ${out}(${text.length}文字)`);
