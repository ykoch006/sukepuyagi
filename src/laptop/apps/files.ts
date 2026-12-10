// files: everything the laptop keeps, as folders and files. places down the
// side (notes and their folders, the journal, tasks, the calendar), the files
// in the one you pick, and double-click (or enter) to open one in its app.
// nothing here touches the computer's own files: it's a view of the laptop's.

import { fromDay } from "./days";
import { cleanEvent, type CalEvent } from "./events";
import { cleanEntry, type Entry } from "./journal";
import { cleanNote, type Note } from "./notes";
import { cleanTask, type Task } from "./tasks";
import { button, download, el, input, statusLine, when, type AppCtx } from "./ui";
import { icon } from "../os/icons";

type Row = { name: string; kind: string; at: number; size: number; app: string; arg: string; icon: string };
type Place = { id: string; name: string; depth: number; rows: () => Row[] };

const size = (o: object) => new TextEncoder().encode(JSON.stringify(o)).length;
const human = (n: number) => (n < 1000 ? `${n} B` : `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)} kB`);

export function mountFiles(body: HTMLElement, { vault, open }: AppCtx) {
  const notes = vault.collection<Note>("note", cleanNote);
  const entries = vault.collection<Entry>("journal", cleanEntry);
  const tasks = vault.collection<Task>("task", cleanTask);
  const events = vault.collection<CalEvent>("event", cleanEvent);
  body.classList.add("filesApp");
  let place = "notes";
  let picked: string | null = null;

  const noteRow = (n: Note & { id: string; at: number }): Row => ({ name: n.title || n.text.split("\n")[0].slice(0, 40) || "untitled", kind: "note", at: n.at, size: size(n), app: "notes", arg: n.id, icon: "notes" });
  const places = (): Place[] => {
    const all = notes.all();
    const folders = [...new Set(all.map((n) => n.folder).filter(Boolean))].sort();
    return [
      { id: "notes", name: "notes", depth: 0, rows: () => all.filter((n) => !n.folder).map(noteRow) },
      ...folders.map((f) => ({ id: `notes/${f}`, name: f, depth: 1, rows: () => all.filter((n) => n.folder === f).map(noteRow) })),
      {
        id: "journal",
        name: "journal",
        depth: 0,
        rows: () => entries.all().map((e) => ({ name: fromDay(e.day).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }), kind: e.mood ? `day · ${e.mood}` : "day", at: e.at, size: size(e), app: "journal", arg: e.day, icon: "journal" })),
      },
      { id: "tasks", name: "tasks", depth: 0, rows: () => tasks.all().map((t) => ({ name: t.title, kind: t.done ? "task · done" : "task", at: t.at, size: size(t), app: "tasks", arg: t.id, icon: "tasks" })) },
      { id: "calendar", name: "calendar", depth: 0, rows: () => events.all().map((e) => ({ name: e.title, kind: `${e.deadline ? "deadline" : "event"} · ${e.day}`, at: e.at, size: size(e), app: "calendar", arg: e.day, icon: "calendar" })) },
    ];
  };

  const side = el("nav", "filesSide");
  side.setAttribute("aria-label", "places");
  const find = input("appField", { type: "search", placeholder: "search everything", maxLength: 80 });
  find.setAttribute("aria-label", "search everything");
  const head = el("div", "filesHead");
  const where = el("span", "filesWhere");
  head.append(where, find);
  const table = el("table", "filesTable");
  const tbody = el("tbody");
  const thead = el("thead");
  const hr = el("tr");
  for (const h of ["name", "kind", "changed", "size"]) hr.append(el("th", "", h));
  thead.append(hr);
  table.append(thead, tbody);
  const tableWrap = el("div", "filesList");
  tableWrap.append(table);
  const foot = el("div", "appTools");
  const count = el("span", "appAside");
  foot.append(
    count,
    button("appBtn", "export everything (.json)", () => {
      const data = { from: "sukepuyagi laptop", at: new Date().toISOString(), ...vault.exportAll() };
      download(`laptop-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), "application/json");
    }),
  );
  const main = el("div", "filesMain");
  main.append(head, tableWrap, foot);
  body.append(side, main, statusLine(vault));

  const paint = () => {
    const ps = places();
    if (!ps.some((p) => p.id === place)) place = "notes";
    side.replaceChildren(
      ...ps.map((p) => {
        const b = button("filesPlace", "", () => {
          place = p.id;
          find.value = "";
          picked = null;
          paint();
        });
        b.dataset.depth = String(p.depth);
        b.setAttribute("aria-pressed", String(p.id === place && !find.value));
        const img = el("img");
        img.src = icon("folder");
        img.alt = "";
        b.append(img, el("span", "", p.name));
        return b;
      }),
    );
    const q = find.value.trim().toLowerCase();
    // a search looks everywhere; otherwise the place's own files
    const rows = (q ? ps.flatMap((p) => p.rows()).filter((r, i, a) => a.findIndex((x) => x.app === r.app && x.arg === r.arg) === i && r.name.toLowerCase().includes(q)) : ps.find((p) => p.id === place)!.rows()).sort((a, b) => b.at - a.at);
    where.textContent = q ? `searching “${find.value.trim()}”` : place.replace("/", " › ");
    tbody.replaceChildren(
      ...rows.map((r) => {
        const tr = el("tr", "filesRow");
        tr.tabIndex = 0;
        const key = `${r.app}/${r.arg}`;
        tr.setAttribute("aria-selected", String(picked === key));
        const name = el("td", "filesName");
        const img = el("img");
        img.src = icon(r.icon);
        img.alt = "";
        name.append(img, el("span", "", r.name));
        tr.append(name, el("td", "", r.kind), el("td", "", when(r.at)), el("td", "filesSize", human(r.size)));
        const go = () => open(r.app, r.arg);
        tr.addEventListener("click", () => {
          picked = key;
          for (const o of tbody.querySelectorAll("tr")) o.setAttribute("aria-selected", String(o === tr));
          if (matchMedia("(pointer: coarse)").matches) go();
        });
        tr.addEventListener("dblclick", go);
        tr.addEventListener("keydown", (e) => {
          if (e.key === "Enter") go();
          else if (e.key === "ArrowDown") (tr.nextElementSibling as HTMLElement | null)?.focus();
          else if (e.key === "ArrowUp") (tr.previousElementSibling as HTMLElement | null)?.focus();
          else return;
          e.preventDefault();
        });
        return tr;
      }),
    );
    if (!rows.length) {
      const tr = el("tr");
      const td = el("td", "appEmpty", q ? "nothing matches" : "nothing here yet");
      td.colSpan = 4;
      tr.append(td);
      tbody.append(tr);
    }
    count.textContent = `${rows.length} item${rows.length === 1 ? "" : "s"} · ${human(rows.reduce((n, r) => n + r.size, 0))}`;
  };
  find.addEventListener("input", paint);
  for (const c of [notes, entries, tasks, events]) c.onChange(paint);
  paint();
}
