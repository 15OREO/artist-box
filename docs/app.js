// ARTIST BOX(出演まとめ PWA)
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
// アーティストの色(artists.json の登録順に割り当て。artists.json に "color" があればそちらを優先)
const PALETTE = [
  "#e5484d", "#0b84f3", "#30a46c", "#d97706", "#8e4ec6", "#e93d82",
  "#3f4450", "#6b7f12", "#a0714f", "#12a594", "#3e63dd", "#f76b15",
];
const VIEWS = ["calendar", "schedule", "artists"];

const state = {
  artists: [],
  events: [],
  status: {},
  tickets: [],
  updatedAt: null,
  period: "upcoming",
  type: "all",
  artist: "all",
  hidden: new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY) || "[]")),
  calMonth: null, // その月の1日
  selected: null, // 選択中の日 (YYYY-MM-DD)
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
function ymdOf(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// 並び順: 日本語名(あいうえお順) → 英語名(ABC順)。先頭の記号(=LOVE の「=」など)は無視する。
// artists.json に "sortName"(読みがな等)があればそれで並べる
const jaCollator = new Intl.Collator("ja", { sensitivity: "base", numeric: true });
function sortKey(a) {
  return (a.sortName || a.name).replace(/^[^\p{L}\p{N}]+/u, "");
}
function isLatin(a) {
  return /^[A-Za-z0-9Ａ-Ｚａ-ｚ０-９]/.test(sortKey(a));
}
function sortArtists(list) {
  return [...list].sort((x, y) => isLatin(x) - isLatin(y) || jaCollator.compare(sortKey(x), sortKey(y)));
}

async function load() {
  const [artists, data] = await Promise.all([
    fetch("data/artists.json", { cache: "no-cache" }).then((r) => r.json()),
    fetch("data/events.json", { cache: "no-cache" }).then((r) => r.json()),
  ]);
  state.artists = sortArtists(artists.map((a, i) => ({ ...a, color: a.color || PALETTE[i % PALETTE.length] })));
  state.events = (data.events || []).filter((e) => parseDate(e.date));
  state.status = data.status || {};
  state.updatedAt = data.updatedAt;
  state.tickets = (data.tickets || []).filter((t) => parseDate(t.start) && parseDate(t.end));
  render();
  showTickets();
}

function artistName(id) {
  return state.artists.find((a) => a.id === id)?.name ?? id;
}
function artistColor(id) {
  return state.artists.find((a) => a.id === id)?.color ?? "#697386";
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
    html += cardHtml(e, state.period === "upcoming");
  }
  el.innerHTML = html;
}

function cardHtml(e, showRel) {
    const d = parseDate(e.date);
    const w = d.getDay();
    const rel = showRel ? relLabel(d) : "";
    const endLabel = e.endDate && e.endDate !== e.date ? (() => {
      const ed = parseDate(e.endDate);
      return ed ? `〜${ed.getMonth() + 1}/${ed.getDate()}` : "";
    })() : "";
    const where = [e.time, e.venue].filter(Boolean).join(" ・ ");
    return `
      <article class="card ${rel === "今日" ? "today" : ""}" data-id="${esc(e.id)}" tabindex="0" style="--artist:${esc(artistColor(e.artistId))}">
        <div class="date"><span class="d">${d.getDate()}</span><span class="w ${w === 0 ? "sun" : w === 6 ? "sat" : ""}">${WEEK[w]}</span></div>
        <div class="body">
          <div class="meta">
            <span class="badge ${esc(e.type)}">${TYPES[e.type] ?? "その他"}</span>
            <span class="artist-name"><i class="dot"></i>${esc(artistName(e.artistId))}</span>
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
            <div class="name"><i class="dot" style="--artist:${esc(a.color)}"></i>${esc(a.name)}</div>
            <div class="sub">これからの予定 ${counts[a.id] || 0}件 ・ <a href="${esc(a.url)}" target="_blank" rel="noopener">公式サイト</a></div>
            ${a.profile ? `<button class="btn member-btn" data-profile="${esc(a.id)}">👥 メンバーを見る</button>` : ""}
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

// ---- 受付中の抽選 ----
function openTickets() {
  const today = todayStart();
  return state.tickets
    .filter((t) => !state.hidden.has(t.artistId) && parseDate(t.start) <= today && today <= parseDate(t.end))
    .sort((a, b) => a.end.localeCompare(b.end) || (a.endTime || "").localeCompare(b.endTime || ""));
}

function md(ymd) {
  const d = parseDate(ymd);
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]})`;
}

function ticketHtml(t) {
  const left = daysFromToday(parseDate(t.end));
  const remain = left === 0 ? "今日締切" : left === 1 ? "明日締切" : `締切まであと${left}日`;
  return `
    <article class="card open ticket" style="--artist:${esc(artistColor(t.artistId))}">
      <div class="date deadline ${left <= 1 ? "urgent" : ""}"><span class="mo">締切</span><span class="d">${parseDate(t.end).getDate()}</span><span class="w">${parseDate(t.end).getMonth() + 1}月</span></div>
      <div class="body">
        <div class="meta">
          <span class="badge ticket">${esc(t.name)}</span>
          <span class="artist-name"><i class="dot"></i>${esc(artistName(t.artistId))}</span>
          <span class="soon ${left <= 1 ? "urgent" : ""}">${remain}</span>
        </div>
        <div class="title">${esc(t.target)}</div>
        <div class="where">受付:${md(t.start)}${t.startTime ? " " + esc(t.startTime) : ""} 〜 ${md(t.end)}${t.endTime ? " " + esc(t.endTime) : ""}</div>
        ${t.detail ? `<div class="detail">${esc(t.detail)}</div>` : ""}
        <div class="actions">
          ${t.url ? `<a class="btn primary" href="${esc(t.url)}" target="_blank" rel="noopener">受付ページを開く</a>` : ""}
        </div>
      </div>
    </article>`;
}

function renderTicketButton() {
  const n = openTickets().length;
  $("#open-tickets").hidden = !n;
  $("#open-tickets").textContent = `🎟 受付中 ${n}`;
}

function showTickets() {
  const list = openTickets();
  if (!list.length) return false;
  $("#tickets-title").textContent = `🎟 受付中の抽選(${list.length}件)`;
  $("#tickets-list").innerHTML = list.map(ticketHtml).join("");
  $("#tickets").hidden = false;
  document.body.classList.add("sheet-open");
  return true;
}

// ---- メンバー紹介(試作) ----
function showProfile(id) {
  const a = state.artists.find((x) => x.id === id);
  if (!a || !a.profile) return;
  const p = a.profile;
  $("#profile-title").textContent = a.name;
  $("#profile-body").innerHTML = `
    ${p.photo ? `<img class="group-photo" src="${esc(p.photo)}" alt="${esc(a.name)} アーティスト写真" loading="lazy">` : ""}
    ${p.ltr ? `<div class="ltr-label">写真 左から</div>` : ""}
    ${p.members.some((m) => m.img)
      ? `<ul class="member-grid">
      ${p.members.map((m) => `
        <li class="member" style="--artist:${esc(a.color)}">
          <img src="${esc(m.img)}" alt="${esc(m.name)}" loading="lazy">
          <div class="m-name">${esc(m.name)}</div>
          ${m.part ? `<div class="m-part">${esc(m.part)}</div>` : ""}
          ${m.note ? `<div class="m-note">${esc(m.note)}</div>` : ""}
        </li>`).join("")}
    </ul>`
      : `<ol class="member-row" style="--artist:${esc(a.color)}">
      ${p.members.map((m, i) => `
        <li>${p.ltr ? `<span class="m-num">${i + 1}</span>` : ""}<span class="m-name">${esc(m.name)}</span>${m.part ? `<span class="m-part">${esc(m.part)}</span>` : ""}</li>`).join("")}
    </ol>`}
    <p class="hint">写真・名前は<a href="${esc(p.source || a.url)}" target="_blank" rel="noopener">公式サイトのプロフィール</a>から表示しています。</p>`;
  $("#profile").hidden = false;
  $("#profile").scrollTop = 0;
  document.body.classList.add("sheet-open");
}
function closeProfile() {
  $("#profile").hidden = true;
  if ($("#tickets").hidden) document.body.classList.remove("sheet-open");
}

function closeTickets() {
  $("#tickets").hidden = true;
  document.body.classList.remove("sheet-open");
}

// アプリを裏に回して30分以上たってから戻ったときも、受付中の抽選をもう一度出す
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 30 * 60000 && $("#tickets").hidden) showTickets();
});

// ---- カレンダー ----
function renderCalChips() {
  $("#cal-artist-chips").innerHTML = state.artists
    .map((a) => {
      const on = !state.hidden.has(a.id);
      return `<button class="chip artist-chip ${on ? "on" : ""}" data-cal-artist="${esc(a.id)}" aria-pressed="${on}" style="--artist:${esc(a.color)}"><i class="dot"></i>${esc(a.name)}</button>`;
    })
    .join("");
}

function eventsByDay() {
  const map = {};
  for (const e of state.events) {
    if (state.hidden.has(e.artistId)) continue;
    const start = parseDate(e.date);
    const end = parseDate(e.endDate) || start;
    for (let d = new Date(start), n = 0; d <= end && n < 62; d.setDate(d.getDate() + 1), n++) {
      (map[ymdOf(d)] ||= []).push(e);
    }
  }
  for (const k in map) map[k].sort((a, b) => (a.time || "").localeCompare(b.time || ""));
  return map;
}

function renderCalendar() {
  const today = todayStart();
  if (!state.calMonth) state.calMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  if (!state.selected) state.selected = ymdOf(today);
  const m = state.calMonth;
  $("#cal-title").textContent = `${m.getFullYear()}年${m.getMonth() + 1}月`;
  const byDay = eventsByDay();
  const todayStr = ymdOf(today);
  const MAX = 3;
  let html = WEEK.map((w, i) => `<div class="cal-week ${i === 0 ? "sun" : i === 6 ? "sat" : ""}">${w}</div>`).join("");
  const lead = m.getDay();
  for (let i = 0; i < lead; i++) html += `<div class="cal-cell blank"></div>`;
  const days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  for (let day = 1; day <= days; day++) {
    const d = new Date(m.getFullYear(), m.getMonth(), day);
    const key = ymdOf(d);
    const list = byDay[key] || [];
    const w = d.getDay();
    const cls = ["cal-cell", key === todayStr ? "today" : "", key === state.selected ? "selected" : "", d < today ? "past" : ""].join(" ");
    const pills = list
      .slice(0, MAX)
      .map((e) => `<span class="pill" style="--artist:${esc(artistColor(e.artistId))}">${esc(e.title)}</span>`)
      .join("");
    const more = list.length > MAX ? `<span class="more">+${list.length - MAX}</span>` : "";
    html += `<button class="${cls}" data-day="${key}" aria-label="${m.getMonth() + 1}月${day}日 予定${list.length}件">
      <span class="num ${w === 0 ? "sun" : w === 6 ? "sat" : ""}">${day}</span>${pills}${more}</button>`;
  }
  const trail = (7 - ((lead + days) % 7)) % 7;
  for (let i = 0; i < trail; i++) html += `<div class="cal-cell blank"></div>`;
  $("#calendar").innerHTML = html;
  renderDayEvents(byDay);
}

function renderDayEvents(byDay = eventsByDay()) {
  const d = parseDate(state.selected);
  const list = byDay[state.selected] || [];
  const head = `<div class="month">${d.getMonth() + 1}月${d.getDate()}日(${WEEK[d.getDay()]})の予定</div>`;
  $("#day-events").innerHTML = head + (list.length ? list.map((e) => cardHtml(e, true)).join("") : `<div class="empty small">予定はありません</div>`);
}

function moveMonth(n) {
  const m = state.calMonth;
  state.calMonth = new Date(m.getFullYear(), m.getMonth() + n, 1);
  // 移動先の月に今日があれば今日、なければ1日を選ぶ
  const t = todayStart();
  const sameMonth = t.getFullYear() === state.calMonth.getFullYear() && t.getMonth() === state.calMonth.getMonth();
  state.selected = ymdOf(sameMonth ? t : state.calMonth);
  renderCalendar();
}

function setHidden(id, hide) {
  hide ? state.hidden.add(id) : state.hidden.delete(id);
  localStorage.setItem(HIDDEN_KEY, JSON.stringify([...state.hidden]));
  render();
}

function renderUpdated() {
  if (!state.updatedAt) return ($("#updated").textContent = "");
  const d = new Date(state.updatedAt);
  $("#updated").textContent = `更新 ${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function render() {
  renderTicketButton();
  renderCalChips();
  renderCalendar();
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
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//artist-box//JP", "BEGIN:VEVENT",
    `UID:${e.id}@artist-box`,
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
  if (t.matches("[data-close-profile]")) {
    closeProfile();
  } else if (t.matches("[data-profile]")) {
    showProfile(t.dataset.profile);
  } else if (t.matches("[data-close-tickets]")) {
    closeTickets();
  } else if (t.matches("[data-open-tickets]")) {
    showTickets();
  } else if (t.matches("[data-day]")) {
    state.selected = t.dataset.day;
    document.querySelectorAll(".cal-cell.selected").forEach((c) => c.classList.remove("selected"));
    t.classList.add("selected");
    renderDayEvents();
  } else if (t.matches("[data-cal-move]")) {
    moveMonth(+t.dataset.calMove);
  } else if (t.matches("[data-cal-today]")) {
    state.calMonth = null;
    state.selected = null;
    renderCalendar();
  } else if (t.matches("[data-cal-artist]")) {
    const id = t.dataset.calArtist;
    setHidden(id, !state.hidden.has(id));
  } else if (t.matches("[data-period]")) {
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
    for (const name of VIEWS) $(`#view-${name}`).hidden = v !== name;
    window.scrollTo(0, 0);
  } else if (t.matches("article.card") && !t.closest(".sheet")) {
    t.classList.toggle("open");
  }
});

document.addEventListener("change", (ev) => {
  const id = ev.target.dataset?.toggle;
  if (!id) return;
  setHidden(id, !ev.target.checked);
});

// カレンダーを左右にスワイプして月を移動
let touch = null;
$("#calendar").addEventListener("touchstart", (ev) => {
  touch = { x: ev.touches[0].clientX, y: ev.touches[0].clientY };
}, { passive: true });
$("#calendar").addEventListener("touchend", (ev) => {
  if (!touch) return;
  const dx = ev.changedTouches[0].clientX - touch.x;
  const dy = ev.changedTouches[0].clientY - touch.y;
  touch = null;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) moveMonth(dx < 0 ? 1 : -1);
});

document.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && !$("#profile").hidden) return closeProfile();
  if (ev.key === "Escape" && !$("#tickets").hidden) return closeTickets();
  if ((ev.key === "Enter" || ev.key === " ") && ev.target.matches("article.card")) {
    ev.preventDefault();
    ev.target.classList.toggle("open");
  }
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

load().catch((err) => {
  $("#calendar").innerHTML = "";
  $("#day-events").innerHTML = `<div class="empty">データを読み込めませんでした<br>${esc(err.message)}</div>`;
  $("#event-list").innerHTML = `<div class="empty">データを読み込めませんでした<br>${esc(err.message)}</div>`;
});
