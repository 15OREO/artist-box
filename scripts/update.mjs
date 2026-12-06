// 各アーティストの公式サイトを読み、Claudeで予定を抽出して docs/data/events.json を更新する。
// 使い方: node scripts/update.mjs            (全員)
//         node scripts/update.mjs <artistId> (1組だけ)
// 認証: ANTHROPIC_API_KEY(GitHub Actions)または `ant auth login`(手元のPC)
import Anthropic from "@anthropic-ai/sdk";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const DATA = new URL("../docs/data/", import.meta.url);
const MODEL = "claude-opus-5-5";
const USER_AGENT = "ShutsuenMatomeBot/1.0 (personal schedule reader; low frequency)";
const MAX_PAGES = 8; // 1アーティストあたり読むページ数の上限
const MAX_CHARS_PER_PAGE = 40000;
const KEEP_PAST_DAYS = 120;
const TYPES = ["live", "tv", "radio", "release", "event", "other"];

// 予定が載っていそうなリンクの手がかり(優先度順)
const LINK_HINTS = [
  /schedule|スケジュール/i,
  /live|tour|concert|ライブ|ツアー|公演/i,
  /media|tv|radio|メディア|テレビ|ラジオ|出演/i,
  /event|イベント/i,
  /news|info|topics|ニュース|お知らせ|インフォメーション/i,
];

let client; // AIを使うときだけ作る(--dry では不要)

// ---------- 取得 ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const robotsCache = new Map();

async function allowedByRobots(url) {
  const u = new URL(url);
  if (!robotsCache.has(u.origin)) {
    let rules = [];
    try {
      const res = await fetch(`${u.origin}/robots.txt`, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(10000) });
      if (res.ok) {
        let applies = false;
        for (const line of (await res.text()).split(/\r?\n/)) {
          const [k, ...rest] = line.split(":");
          const key = k.trim().toLowerCase();
          const val = rest.join(":").trim();
          if (key === "user-agent") applies = val === "*";
          else if (applies && key === "disallow" && val) rules.push(val);
        }
      }
    } catch {
      /* robots.txt が取れない場合は制限なしとみなす */
    }
    robotsCache.set(u.origin, rules);
  }
  return !robotsCache.get(u.origin).some((p) => u.pathname.startsWith(p));
}

async function fetchHtml(url) {
  const res = await fetch(url, { headers: { "user-agent": USER_AGENT, "accept-language": "ja" }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  // 文字コード判定(Shift_JIS / EUC-JP のサイトにも対応)
  let charset = /charset=([\w-]+)/i.exec(res.headers.get("content-type") || "")?.[1];
  if (!charset) charset = /<meta[^>]+charset=["']?([\w-]+)/i.exec(buf.subarray(0, 4096).toString("latin1"))?.[1];
  try {
    return new TextDecoder(charset || "utf-8").decode(buf);
  } catch {
    return new TextDecoder("utf-8").decode(buf);
  }
}

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function htmlToText(html) {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript|svg|iframe)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(br|\/p|\/li|\/div|\/tr|\/h\d|\/dt|\/dd|\/section|\/article)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t　]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

// 末尾スラッシュの有無は同じページとみなす
const sameKey = (u) => u.replace(/\/(\?|$)/, "$1");

function findLinks(html, baseUrl) {
  const base = new URL(baseUrl);
  const found = [];
  for (const m of html.matchAll(/<a\s[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let url;
    try {
      url = new URL(decodeEntities(m[1]), base);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol)) continue;
    const sameSite = url.hostname === base.hostname || url.hostname.endsWith("." + base.hostname.replace(/^www\./, ""));
    // ファンクラブ等の会員向けサブドメインは読まない
    if (!sameSite || /^(fc|fanclub|sp|m)\./i.test(url.hostname) && url.hostname !== base.hostname) continue;
    if (/\.(jpg|jpeg|png|gif|pdf|zip|mp3|mp4)$/i.test(url.pathname) || url.pathname.includes("/redirect/")) continue;
    // 公式サイトのフォルダ外(例: ygex.jp/treasure/ 以外の他アーティスト)は読まない
    if (url.hostname === base.hostname && !url.pathname.startsWith(base.pathname)) continue;
    const label = `${url.pathname} ${htmlToText(m[2])}`;
    const rank = LINK_HINTS.findIndex((re) => re.test(label));
    if (rank < 0) continue;
    // 一覧ページを個別記事より先に読む
    const isDetail = /detail|\/\d{3,}|[0-9a-f]{8}-[0-9a-f]{4}|[?&]id=/i.test(url.pathname + url.search);
    const href = url.href.replace(/#.*$/, "");
    found.push({ url: href, key: sameKey(href), score: rank + (isDetail ? 10 : 0) });
  }
  found.sort((a, b) => a.score - b.score);
  const seen = new Set([sameKey(baseUrl)]);
  return found.filter((f) => !seen.has(f.key) && seen.add(f.key)).map((f) => f.url);
}

async function collectPages(artist) {
  const pages = [];
  const urls = [artist.url, ...(artist.extraUrls || [])];
  const seen = new Set();
  let topHtml = null;

  for (let i = 0; i < urls.length && pages.length < MAX_PAGES; i++) {
    const url = urls[i];
    if (seen.has(sameKey(url))) continue;
    seen.add(sameKey(url));
    if (!(await allowedByRobots(url))) {
      console.warn(`  robots.txt で禁止のため読みません: ${url}`);
      continue;
    }
    try {
      const html = await fetchHtml(url);
      if (i === 0) {
        topHtml = html;
        // 自動で見つけたリンクは、指定URLの後ろに足す
        for (const link of findLinks(html, url)) if (!urls.includes(link)) urls.push(link);
      }
      let text = htmlToText(html);
      if (text.length > MAX_CHARS_PER_PAGE) {
        console.warn(`  長いページのため先頭 ${MAX_CHARS_PER_PAGE} 文字だけ読みます: ${url}`);
        text = text.slice(0, MAX_CHARS_PER_PAGE);
      }
      if (text.length < 200) console.warn(`  本文がほとんどありません(JavaScriptで表示するサイトの可能性): ${url}`);
      pages.push({ url, text });
    } catch (err) {
      console.warn(`  取得失敗 ${url}: ${err.message}`);
    }
    await sleep(1000); // サイトに負担をかけないよう1秒あける
  }
  if (!topHtml && !pages.length) throw new Error("公式サイトを読み込めませんでした");
  return pages;
}

// ---------- 抽出(Claude) ----------
const SCHEMA = {
  type: "object",
  properties: {
    events: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: TYPES },
          title: { type: "string" },
          date: { type: "string" },
          end_date: { type: "string" },
          time: { type: "string" },
          venue: { type: "string" },
          detail: { type: "string" },
          source_url: { type: "string" },
        },
        required: ["type", "title", "date", "end_date", "time", "venue", "detail", "source_url"],
        additionalProperties: false,
      },
    },
  },
  required: ["events"],
  additionalProperties: false,
};

const SYSTEM = `あなたはアーティスト公式サイトの本文から、ファンが知りたい予定を正確に抜き出す担当です。

抜き出す予定:
- live: ライブ、コンサート、ツアーの各公演、フェス出演
- tv: テレビ出演(番組名をvenueに)
- radio: ラジオ・配信番組への出演
- release: CD・配信・映像作品・書籍などの発売日
- event: リリースイベント、握手会、ポップアップ、展示など
- other: 上記以外で日付のある予定

ルール:
- ページに書かれていることだけを使う。推測で日付や会場を作らない。
- date は YYYY-MM-DD。年が書かれていなければ、今日の日付から見て最も自然な年を選ぶ(過去の月日なら翌年とは限らないので、文脈で判断)。
- 日付が特定できない予定(「近日」「春頃」など)は含めない。
- 期間のある予定は end_date に終了日(YYYY-MM-DD)、なければ空文字。
- ツアーは公演ごとに1件ずつ。同じ予定が複数ページにあれば1件にまとめる。
- time は「OPEN 17:00 / START 18:00」「19:00〜20:54」など原文に近い形。不明なら空文字。
- venue はライブなら会場名(都市名があれば添える)、tv/radio なら放送局と番組名。
- title は簡潔に(アーティスト名は不要)。detail はチケット情報など補足を1〜2文、なければ空文字。
- source_url はその予定が載っていたページのURL。
- 予定が1つもなければ events を空配列にする。`;

async function extractEvents(artist, pages) {
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
  const body = pages.map((p) => `=== ページ: ${p.url} ===\n${p.text}`).join("\n\n");

  client ??= new Anthropic();
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: `今日の日付: ${today}(日本時間)\nアーティスト: ${artist.name}\n\n${body}`,
      },
    ],
  });

  if (response.stop_reason === "refusal") throw new Error("抽出を断られました");
  if (response.stop_reason === "max_tokens") throw new Error("出力が長すぎて途中で切れました");
  const text = response.content.find((b) => b.type === "text")?.text;
  if (!text) throw new Error("抽出結果が空でした");
  const parsed = JSON.parse(text);
  const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);

  return parsed.events
    .filter((e) => isYmd(e.date) && e.title && TYPES.includes(e.type))
    .map((e) => ({
      id: createHash("sha1").update(`${artist.id}|${e.type}|${e.date}|${e.title}`).digest("hex").slice(0, 12),
      artistId: artist.id,
      type: e.type,
      title: e.title,
      date: e.date,
      endDate: isYmd(e.end_date) ? e.end_date : "",
      time: e.time,
      venue: e.venue,
      detail: e.detail,
      url: /^https?:\/\//.test(e.source_url) ? e.source_url : artist.url,
    }));
}

// ---------- メイン ----------
async function main() {
  const artists = JSON.parse(await readFile(new URL("artists.json", DATA), "utf8"));
  const prev = JSON.parse(await readFile(new URL("events.json", DATA), "utf8").catch(() => "{}"));
  const args = process.argv.slice(2);
  const dry = args.includes("--dry"); // サイトを読むだけ(AIは使わない・保存しない)
  const only = args.find((a) => !a.startsWith("--"));
  const targets = artists.filter((a) => (!only || a.id === only) && !/example\.com/.test(a.url));

  const now = new Date().toISOString();
  const todayStr = now.slice(0, 10);
  const cutoff = new Date(Date.now() - KEEP_PAST_DAYS * 86400000).toISOString().slice(0, 10);
  const artistIds = new Set(artists.map((a) => a.id));
  let events = (prev.events || []).filter((e) => artistIds.has(e.artistId));
  const status = Object.fromEntries(Object.entries(prev.status || {}).filter(([id]) => artistIds.has(id)));
  // 予定を初めて見つけた日時(アプリの「新しいライブ」表示に使う)。既存の予定は元の値を引き継ぐ
  const addedAtById = new Map((prev.events || []).map((e) => [e.id, e.addedAt || ""]));

  for (const artist of targets) {
    console.log(`▶ ${artist.name}`);
    try {
      const pages = await collectPages(artist);
      if (dry) {
        for (const p of pages) console.log(`  ${String(p.text.length).padStart(6)}文字  ${p.url}`);
        continue;
      }
      // 前回とページ内容が同じならAIを呼ばずに済ませる(費用節約)
      const hash = createHash("sha1").update(pages.map((p) => p.url + "\n" + p.text).join("\n")).digest("hex");
      if (status[artist.id]?.ok && status[artist.id].hash === hash) {
        status[artist.id] = { ...status[artist.id], checkedAt: now };
        console.log("  前回から変化なし(AIは使いません)");
        continue;
      }
      const found = await extractEvents(artist, pages);
      // このアーティストの「これからの予定」は最新の結果で置き換え、過去分は残す
      const past = events.filter((e) => e.artistId === artist.id && (e.endDate || e.date) < todayStr);
      const others = events.filter((e) => e.artistId !== artist.id);
      const stamped = found.map((e) => ({ ...e, addedAt: addedAtById.has(e.id) ? addedAtById.get(e.id) : now }));
      const merged = new Map([...past, ...stamped].map((e) => [e.id, e]));
      events = [...others, ...merged.values()];
      status[artist.id] = { ok: true, checkedAt: now, pages: pages.length, message: "", hash };
      console.log(`  ${pages.length}ページ読んで ${found.length}件見つかりました`);
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) {
        console.error("Claude APIの認証に失敗しました。ANTHROPIC_API_KEY を確認してください。");
        process.exit(1);
      } else if (err instanceof Anthropic.RateLimitError) {
        console.warn("  APIの利用上限に達しました。前回のデータを残します。");
      } else if (err instanceof Anthropic.APIError) {
        console.warn(`  APIエラー(${err.status}): ${err.message}`);
      } else {
        console.warn(`  失敗: ${err.message}`);
      }
      status[artist.id] = { ok: false, checkedAt: now, pages: 0, message: String(err.message).slice(0, 120) };
    }
  }

  if (dry) return;
  events = events.filter((e) => (e.endDate || e.date) >= cutoff);
  events.sort((a, b) => a.date.localeCompare(b.date));
  // 抽選・チケットの受付期間(tickets)はこのスクリプトでは集めないので、前回の内容をそのまま残す
  const tickets = prev.tickets || [];
  await writeFile(new URL("events.json", DATA), JSON.stringify({ updatedAt: now, status, events, tickets }, null, 2) + "\n");
  console.log(`完了: 合計 ${events.length}件`);
}

import { pathToFileURL } from "node:url";
if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
export { fetchHtml, htmlToText, findLinks, collectPages };
