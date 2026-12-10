// the journal: one entry a day, with a mood if you want one. browse and
// search the days down the side; export the lot as markdown. it's only ever
// kept in this browser, or with your own account.

import { addDays, fromDay, isDay, journalId, today } from "./days";
import { button, careful, download, el, input, statusLine, str, type AppCtx } from "./ui";

export const MOODS = ["calm", "good", "tired", "low", "busy", "bright"] as const;
export type Entry = { day: string; text: string; mood: string };
const TEXT_MAX = 14_000;

export const cleanEntry = (r: any): Entry | null =>
  r && typeof r === "object" && isDay(r.day) ? { day: r.day, text: str(r.text, TEXT_MAX), mood: MOODS.includes(r.mood) ? r.mood : "" } : null;

const long = (day: string) => fromDay(day).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export function mountJournal(body: HTMLElement, { vault }: AppCtx) {
  const entries = vault.collection<Entry>("journal", cleanEntry);
  body.classList.add("journalApp", "split");
  let day = today();

  const side = el("div", "splitSide");
  const find = input("appField", { type: "search", placeholder: "search the journal", maxLength: 80 });
  find.setAttribute("aria-label", "search the journal");
  const list = el("ul", "appList");
  side.append(button("appBtn", "today", () => go(today())), find, list, button("appBtn", "export all (.md)", exportAll));

  const main = el("div", "splitMain");
  const nav = el("div", "journalNav");
  const date = el("h3", "journalDay");
  nav.append(button("appBtn", "‹", () => go(addDays(day, -1))), date, button("appBtn", "›", () => go(addDays(day, 1))));
  const moods = el("div", "appTabs");
  moods.setAttribute("role", "group");
  moods.setAttribute("aria-label", "mood");
  const text = el("textarea", "appField journalText");
  text.maxLength = TEXT_MAX;
  text.setAttribute("aria-label", "today's entry");
  const note = el("p", "appNote");
  const clear = careful("clear this day", () => {
    entries.remove(journalId(day));
    fill();
  });
  main.append(nav, moods, text, note, clear);
  body.append(side, main, statusLine(vault));

  let mood = "";
  let saveAt = 0;
  const future = () => day > today();
  const save = () => {
    clearTimeout(saveAt);
    if (future()) return;
    const id = journalId(day);
    if (!text.value.trim() && !mood) {
      if (entries.get(id)) entries.remove(id);
      return;
    }
    note.textContent = entries.put({ day, text: text.value, mood }, id) ? "" : "this entry is too long to keep";
  };
  text.addEventListener("input", () => {
    clearTimeout(saveAt);
    saveAt = window.setTimeout(save, 600);
  });
  text.addEventListener("blur", save);

  function paintMoods() {
    moods.replaceChildren(
      ...MOODS.map((m) => {
        const b = button("appBtn", m, () => {
          mood = mood === m ? "" : m;
          paintMoods();
          save();
        });
        b.setAttribute("aria-pressed", String(mood === m));
        b.disabled = future();
        return b;
      }),
    );
  }
  function fill() {
    const e = entries.get(journalId(day));
    date.textContent = day === today() ? `today · ${long(day)}` : long(day);
    text.value = e?.text ?? "";
    mood = e?.mood ?? "";
    text.disabled = future();
    text.placeholder = future() ? "this day hasn't happened yet" : "how was it?";
    clear.hidden = !e;
    note.textContent = "";
    paintMoods();
  }
  function paintList() {
    const q = find.value.trim().toLowerCase();
    const all = entries
      .all()
      .filter((e) => !q || e.text.toLowerCase().includes(q) || e.mood.includes(q))
      .sort((a, b) => b.day.localeCompare(a.day));
    list.replaceChildren(
      ...all.map((e) => {
        const li = el("li");
        const b = button("appItem", "", () => go(e.day));
        b.setAttribute("aria-current", String(e.day === day));
        b.append(el("span", "appItemTitle", fromDay(e.day).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })), el("span", "appItemMeta", [e.mood, e.text.slice(0, 40)].filter(Boolean).join(" · ")));
        li.append(b);
        return li;
      }),
    );
    if (!all.length) list.append(el("li", "appEmpty", q ? "nothing matches" : "no entries yet"));
  }
  function go(d: string) {
    save();
    day = d;
    fill();
    paintList();
  }
  function exportAll() {
    save();
    const all = entries.all().sort((a, b) => a.day.localeCompare(b.day));
    download("journal.md", all.map((e) => `## ${long(e.day)}${e.mood ? ` · ${e.mood}` : ""}\n\n${e.text}\n`).join("\n"), "text/markdown");
  }
  find.addEventListener("input", paintList);
  entries.onChange(() => {
    if (document.activeElement !== text) fill();
    paintList();
  });
  fill();
  paintList();
  return {
    take(d: string) {
      if (isDay(d)) go(d);
    },
  };
}
