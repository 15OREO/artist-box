// 出演まとめ PWA
const TYPES = {
  live: "ライブ",
  tv: "テレビ",
  radio: "ラジオ",
  release: "リリース",
  event: "イベント",
  other: "その他",
};
const WEEK = ["日", "月", "火", "水", "木", "金", "土"];
const HIDDEN_KEY = "hiddenArtists";

const state = {
  artists: [],
  events: [],
  status: {},
  updatedAt: null,
  period: "upcoming",
  type: "all",
  artist: "all",
  hidden: new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) || "[]")),
};

const $ = (sel) => document.querySelector(sel);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function parseDate(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || "");
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
function todayStart() {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
}
function daysFromToday(d) {
  return Math.round((d - todayStart()) / 86400000);
}

async function load() {
  const [artists, data] = await Promise.all([
    fetch("data/artists.json", { cache: "no-cache" }).then((r) => r.json()),
    fetch("data/events.json", { cache: "no-cache" }).then((r) => r.json()),
  ]);
  state.artists = artists;
  state.events = (data.events || []).filter((e) => parseDate(e.date));
  state.status = data.status || {};
  state.updatedAt = data.updatedAt;
  render();
}

function artistName(id) {
  return state.artists.find((a) => a.id === id)?.name ?? id;
}

function visibleEvents() {
  const today = todayStart();
  let list = state.events.filter((e) => !state.hidden.has(e.artistId));
  list = list.filter((e) => {
    const end = parseDate(e.endDate) || parseDate(e.date);
    return state.period === "upcoming" ? end >= today : end < today;
  });
  if (state.type !== "all") list = list.filter((e) => e.type === state.type);
  if (state.artist !== "all") list = list.filter((e) => e.artistId === state.artist);
  list.sort((a, b) => (a.date + (a.time || "")).localeCompare(b.date + (b.time || "")));
  if (state.period === "past") list.reverse();
  return list;
}

function renderChips() {
  const typeChips = [["all", "すべて"], ...Object.entries(TYPES)];
  $("#type-chips").innerHTML = typeChips
    .map(([k, v]) => `<button class="chip ${state.type === k ? "active" : ""}" data-type="${k}">${v}</button>`)
    .join("");

  const shown = state.artists.filter((a) => !state.hidden.has(a.id));
  if (state.artist !== "all" && !shown.some((a) => a.id === state.artist)) state.artist = "all";
  $("#artist-chips").innerHTML = [{ id: "all", name: "全アーティスト" }, ...shown]
    .map((a) => `<button class="chip ${state.artist === a.id ? "active" : ""}" data-artist="${esc(a.id)}">${esc(a.name)}</button>`)
    .join("");
}

function relLabel(d) {
  const n = daysFromToday(d);
  if (n === 0) return "今日";
  if (n === 1) return "明日";
  if (n > 1 && n <= 14) return `あと${n}日`;
  return "";
}

function renderEvents() {
  const list = visibleEvents();
  const el = $("#event-list");
  if (!list.length) {
    el.innerHTML = `<div class="empty">${
      state.events.length ? "該当する予定はありません" : "まだ予定がありません。<br>アーティストの公式サイトURLを登録すると、ここに表示されます。"
    }</div>`;
    return;
  }
  let html = "";
  let month = "";
  for (const e of list) {
    const d = parseDate(e.date);
    const m = `${d.getFullYear()}年${d.getMonth() + 1}月`;
    if (m !== month) {
      month = m;
      html += `<div class="month">${m}</div>`;
    }
    const w = d.getDay();
    const rel = state.period === "upcoming" ? relLabel(d) : "";
    const endLabel = e.endDate && e.endDate !== e.date ? (() => {
      const ed = parseDate(e.endDate);
      return ed ? `〜${ed.getMonth() + 1}/${ed.getDate()}` : "";
    })() : "";
    const where = [e.time, e.venue].filter(Boolean).join(" ・ ");
    html += `
      <article class="card ${rel === "今日" ? "today" : ""}" data-id="${esc(e.id)}" tabindex="0">
        <div class="date"><span class="d">${d.getDate()}</span><span class="w ${w === 0 ? "sun" : w === 6 ? "sat" : ""}">${WEEK[w]}</span></div>
        <div class="body">
          <div class="meta">
            <span class="badge ${esc(e.type)}">${TYPES[e.type] ?? "その他"}</span>
            <span>${esc(artistName(e.artistId))}</span>
            ${endLabel ? `<span>${esc(endLabel)}</span>` : ""}
            ${rel ? `<span class="soon">${rel}</span>` : ""}
          </div>
          <div class="title">${esc(e.title)}</div>
          ${where ? `<div class="where">${esc(where)}</div>` : ""}
          ${e.detail ? `<div class="detail">${esc(e.detail)}</div>` : ""}
          <div class="actions">
            ${e.url ? `<a class="btn primary" href="${esc(e.url)}" target="_blank" rel="noopener">公式ページ</a>` : ""}
            <button class="btn" data-ics="${esc(e.id)}">カレンダーに追加</button>
            ${navigator.share ? `<button class="btn" data-share="${esc(e.id)}">共有</button>` : ""}
          </div>
        </div>
      </article>`;
  }
  el.innerHTML = html;
}

function renderArtists() {
  const counts = {};
  const today = todayStart();
  for (const e of state.events) {
    if ((parseDate(e.endDate) || parseDate(e.date)) >= today) counts[e.artistId] = (counts[e.artistId] || 0) + 1;
  }
  $("#artist-list").innerHTML =
    state.artists
      .map((a) => {
        const st = state.status[a.id];
        const warn = st && !st.ok ? `<div class="sub warn">前回の取得に失敗:${esc(st.message || "")}</div>` : "";
        return `
        <li class="artist">
          <div class="info">
            <div class="name">${esc(a.name)}</div>
            <div class="sub">これからの予定 ${counts[a.id] || 0}件 ・ <a href="${esc(a.url)}" target="_blank" rel="noopener">公式サイト</a></div>
            ${warn}
          </div>
          <label class="switch" aria-label="${esc(a.name)}を表示">
            <input type="checkbox" data-toggle="${esc(a.id)}" ${state.hidden.has(a.id) ? "" : "checked"}>
            <span></span>
          </label>
        </li>`;
      })
      .join("") || `<li class="empty">登録されたアーティストはまだいません</li>`;
}

function renderUpdated() {
  if (!state.updatedAt) return ($("#updated").textContent = "");
  const d = new Date(state.updatedAt);
  $("#updated").textContent = `更新 ${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function render() {
  renderChips();
  renderEvents();
  renderArtists();
  renderUpdated();
}

// ---- カレンダー(.ics) ----
function icsFor(e) {
  const pad = (n) => String(n).padStart(2, "0");
  const d = parseDate(e.date);
  const ymd = (x) => `${x.getFullYear()}${pad(x.getMonth() + 1)}${pad(x.getDate())}`;
  const t = /(?:START|開演)\s*(\d{1,2}):(\d{2})/i.exec(e.time || "") || /(\d{1,2}):(\d{2})/.exec(e.time || "");
  let start, end;
  if (t) {
    const s = new Date(d.getFullYear(), d.getMonth(), d.getDate(), +t[1], +t[2]);
    const f = new Date(s.getTime() + 2 * 3600000);
    const dt = (x) => `${ymd(x)}T${pad(x.getHours())}${pad(x.getMinutes())}00`;
    start = `DTSTART:${dt(s)}`;
    end = `DTEND:${dt(f)}`;
  } else {
    const last = parseDate(e.endDate) || d;
    const next = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
    start = `DTSTART;VALUE=DATE:${ymd(d)}`;
    end = `DTEND;VALUE=DATE:${ymd(next)}`;
  }
  const text = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, (c) => "\\" + c);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//shutsuen-matome//JP", "BEGIN:VEVENT",
    `UID:${e.id}@shutsuen-matome`,
    start, end,
    `SUMMARY:${text(`[${TYPES[e.type] ?? ""}] ${artistName(e.artistId)} ${e.title}`)}`,
    e.venue ? `LOCATION:${text(e.venue)}` : "",
    `DESCRIPTION:${text([e.time, e.detail, e.url].filter(Boolean).join("\n"))}`,
    e.url ? `URL:${e.url}` : "",
    "END:VEVENT", "END:VCALENDAR",
  ].filter(Boolean).join("\r\n");
}

function downloadIcs(e) {
  const blob = new Blob([icsFor(e)], { type: "text/calendar" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${e.date}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---- イベント ----
document.addEventListener("click", (ev) => {
  const t = ev.target.closest("button, a, article.card, input");
  if (!t) return;
  if (t.matches("[data-period]")) {
    state.period = t.dataset.period;
    document.querySelectorAll("[data-period]").forEach((b) => b.classList.toggle("active", b === t));
    renderEvents();
  } else if (t.matches("[data-type]")) {
    state.type = t.dataset.type;
    renderChips();
    renderEvents();
  } else if (t.matches("[data-artist]")) {
    state.artist = t.dataset.artist;
    renderChips();
    renderEvents();
  } else if (t.matches("[data-ics]")) {
    downloadIcs(state.events.find((e) => e.id === t.dataset.ics));
  } else if (t.matches("[data-share]")) {
    const e = state.events.find((x) => x.id === t.dataset.share);
    navigator.share({ title: e.title, text: `${artistName(e.artistId)} ${e.date} ${e.title}`, url: e.url || undefined }).catch(() => {});
  } else if (t.matches("[data-view]")) {
    const v = t.dataset.view;
    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b === t));
    $("#view-schedule").hidden = v !== "schedule";
    $("#view-artists").hidden = v !== "artists";
    $("#view-title").textContent = v === "schedule" ? "スケジュール" : "アーティスト";
    window.scrollTo(0, 0);
  } else if (t.matches("article.card")) {
    t.classList.toggle("open");
  }
});

document.addEventListener("change", (ev) => {
  const id = ev.target.dataset?.toggle;
  if (!id) return;
  ev.target.checked ? state.hidden.delete(id) : state.hidden.add(id);
  localStorage.setItem(HIDDEN_KEY, JSON.stringify([...state.hidden]));
  render();
});

document.addEventListener("keydown", (ev) => {
  if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches("article.card")) {
    ev.preventDefault();
    ev.target.classList.toggle("open");
  }
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

load().catch((err) => {
  $("#event-list").innerHTML = `<div class="empty">データを読み込めませんでした<br>${esc(err.message)}</div>`;
});
