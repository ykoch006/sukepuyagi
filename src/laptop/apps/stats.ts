// statistics: your own time in the café, added up from every browser you've
// used (signed in) or this one (a guest). nobody else sees them, and they
// earn nothing: they're just for you.

import { addDays, fromDay, today } from "./days";
import { cleanCounts, hours, series, sum, total, type Counts, type Day } from "../os/statsdata";
import { button, el, statusLine, type AppCtx } from "./ui";

type Row = Day & { day: string };
const SPAN = 14;
const NS = "http://www.w3.org/2000/svg";
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};
const short = (d: string) => fromDay(d).toLocaleDateString([], { day: "numeric", month: "short" });
const weekday = (d: string) => fromDay(d).toLocaleDateString([], { weekday: "short" });

// a column chart of one measure over the days: thin bars, rounded at the top,
// a faint grid, and the exact number on hover (or focus) for each day
function columns(rows: Row[], field: "seated" | "focus", label: string, tip: HTMLElement) {
  const W = 420;
  const H = 120;
  const pad = { l: 34, r: 6, t: 8, b: 18 };
  const max = Math.max(30, ...rows.map((r) => r[field]));
  // a round top: 30 min, an hour, two…
  const top = max <= 60 ? 60 : Math.ceil(max / 60) * 60;
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / top);
  const slot = (W - pad.l - pad.r) / rows.length;
  const bw = Math.min(14, slot - 4);
  const s = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "statChart", role: "img", "aria-label": `${label}, last ${rows.length} days` });
  for (const v of [0, top / 2, top]) {
    s.append(svg("line", { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), class: v ? "statGrid" : "statBase" }));
    const t = svg("text", { x: pad.l - 4, y: y(v) + 3, class: "statAxis", "text-anchor": "end" });
    t.textContent = v === 0 ? "0" : v < 60 ? `${v}m` : `${v / 60}h`;
    s.append(t);
  }
  rows.forEach((r, i) => {
    const cx = pad.l + slot * i + slot / 2;
    const v = r[field];
    if (v > 0) {
      const x = cx - bw / 2;
      const yt = Math.min(y(v), y(0) - 2);
      const rad = Math.min(3, bw / 2, y(0) - yt);
      s.append(svg("path", { class: "statBar", d: `M${x},${y(0)} V${yt + rad} Q${x},${yt} ${x + rad},${yt} H${x + bw - rad} Q${x + bw},${yt} ${x + bw},${yt + rad} V${y(0)} Z` }));
    }
    if (i % 2 === rows.length % 2 || i === rows.length - 1) {
      const t = svg("text", { x: cx, y: H - 4, class: "statAxis", "text-anchor": "middle" });
      t.textContent = i === rows.length - 1 ? "today" : weekday(r.day);
      s.append(t);
    }
    // the hover target: the whole column, bigger than the bar
    const hit = svg("rect", { x: cx - slot / 2, y: pad.t, width: slot, height: H - pad.t - pad.b, class: "statHit", tabindex: 0, "aria-label": `${short(r.day)}: ${hours(v)}` });
    const show = () => {
      tip.textContent = `${short(r.day)} · ${hours(v)} ${field === "focus" ? "focusing" : "seated"}`;
      tip.hidden = false;
      const box = s.getBoundingClientRect();
      const host = tip.parentElement!.getBoundingClientRect();
      tip.style.left = `${box.left - host.left + (cx / W) * box.width}px`;
      tip.style.top = `${box.top - host.top + (y(v) / H) * box.height - 6}px`;
    };
    const hide = () => (tip.hidden = true);
    hit.addEventListener("pointerenter", show);
    hit.addEventListener("focus", show);
    hit.addEventListener("pointerleave", hide);
    hit.addEventListener("blur", hide);
    s.append(hit);
  });
  return s;
}

export function mountStats(body: HTMLElement, { vault }: AppCtx) {
  const counts = vault.collection<Counts>("stat", cleanCounts);
  body.classList.add("statsApp");
  let asTable = false;
  const tiles = el("div", "statTiles");
  const charts = el("div", "statCharts");
  const tip = el("div", "statTip");
  tip.hidden = true;
  tip.setAttribute("role", "status");
  const toggle = button("appBtn", "show as a table", () => {
    asTable = !asTable;
    toggle.textContent = asTable ? "show as charts" : "show as a table";
    paint();
  });
  const foot = el("div", "appTools");
  foot.append(toggle, el("span", "appAside", "only you see these. counted while the café is open, in every browser you use signed in."));
  body.append(tiles, charts, foot, tip, statusLine(vault));

  const tile = (big: string, small: string) => {
    const t = el("div", "statTile");
    t.append(el("strong", "", big), el("span", "", small));
    return t;
  };
  function paint() {
    const days = total(counts.all());
    const t0 = today();
    const list = Array.from({ length: SPAN }, (_, i) => addDays(t0, i - SPAN + 1));
    const rows = series(days, list);
    const week = rows.slice(-7);
    const todayRow = rows[rows.length - 1];
    tiles.replaceChildren(
      tile(hours(todayRow.seated), "seated today"),
      tile(hours(todayRow.focus), "focusing today"),
      tile(hours(sum(week, "seated")), "seated in 7 days"),
      tile(String(sum(week, "sessions")), `focus session${sum(week, "sessions") === 1 ? "" : "s"} in 7 days`),
      tile(String(sum(week, "visits")), `visit${sum(week, "visits") === 1 ? "" : "s"} in 7 days`),
    );
    if (asTable) {
      const table = el("table", "filesTable statTable");
      const head = el("tr");
      for (const h of ["day", "here", "seated", "focusing", "sessions", "visits"]) head.append(el("th", "", h));
      const tb = el("tbody");
      for (const r of [...rows].reverse()) {
        const tr = el("tr");
        tr.append(el("td", "", short(r.day)), el("td", "", hours(r.here)), el("td", "", hours(r.seated)), el("td", "", hours(r.focus)), el("td", "", String(r.sessions)), el("td", "", String(r.visits)));
        tb.append(tr);
      }
      const th = el("thead");
      th.append(head);
      table.append(th, tb);
      const wrap = el("div", "filesList");
      wrap.append(table);
      charts.replaceChildren(wrap);
      return;
    }
    const block = (title: string, field: "seated" | "focus") => {
      const b = el("figure", "statFig");
      b.append(el("figcaption", "", `${title}, last ${SPAN} days`), columns(rows, field, title, tip));
      return b;
    };
    charts.replaceChildren(block("minutes seated", "seated"), block("minutes focusing", "focus"));
  }
  counts.onChange(paint);
  paint();
}
