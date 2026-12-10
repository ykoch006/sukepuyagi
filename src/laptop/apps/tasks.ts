// tasks: add one (with a day it's due and a category if you like), tick it
// off, see today's, everything open, or what's done. "focus" starts the
// pomodoro on that task.

import { isDay, today } from "./days";
import { button, careful, el, input, statusLine, str, type AppCtx } from "./ui";

export type Task = { title: string; done: boolean; due: string; cat: string; doneAt: number };

export const cleanTask = (r: any): Task | null =>
  r && typeof r === "object" && typeof r.title === "string"
    ? { title: str(r.title, 200), done: r.done === true, due: isDay(r.due) ? r.due : "", cat: str(r.cat, 30), doneAt: typeof r.doneAt === "number" ? r.doneAt : 0 }
    : null;

type View = "today" | "open" | "done";

export function mountTasks(body: HTMLElement, { vault, timer, open: openApp }: AppCtx) {
  const tasks = vault.collection<Task>("task", cleanTask);
  body.classList.add("tasksApp");
  let view: View = "today";
  let cat = "*";
  let editing: string | null = null;

  const form = el("form", "taskAdd");
  const what = input("appField", { placeholder: "a new task", maxLength: 200, required: true });
  what.setAttribute("aria-label", "new task");
  const due = input("appField", { type: "date" });
  due.setAttribute("aria-label", "due");
  const category = input("appField", { placeholder: "category", maxLength: 30 });
  category.setAttribute("aria-label", "category");
  const cats = el("datalist");
  cats.id = "taskCats";
  category.setAttribute("list", cats.id);
  form.append(what, due, category, Object.assign(el("button", "appBtn", "add"), { type: "submit" }), cats);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = what.value.trim();
    if (!title) return;
    tasks.put({ title, done: false, due: isDay(due.value) ? due.value : "", cat: category.value.trim(), doneAt: 0 });
    what.value = "";
    what.focus();
  });

  const tabs = el("div", "appTabs");
  tabs.setAttribute("role", "group");
  const filter = el("select", "appField");
  filter.setAttribute("aria-label", "category");
  filter.addEventListener("change", () => {
    cat = filter.value;
    paint();
  });
  const head = el("div", "taskHead");
  head.append(tabs, filter);
  const list = el("ul", "taskList");
  body.append(form, head, list, statusLine(vault));

  const row = (t: ReturnType<typeof tasks.all>[number]) => {
    const li = el("li", "taskRow");
    li.dataset.done = String(t.done);
    const box = input("", { type: "checkbox", checked: t.done });
    box.setAttribute("aria-label", t.done ? `not done: ${t.title}` : `done: ${t.title}`);
    box.addEventListener("change", () => tasks.put({ ...t, done: box.checked, doneAt: box.checked ? Date.now() : 0 }, t.id));
    li.append(box);
    if (editing === t.id) {
      const f = el("form", "taskEdit");
      const ti = input("appField", { value: t.title, maxLength: 200, required: true });
      const du = input("appField", { type: "date", value: t.due });
      const ca = input("appField", { value: t.cat, maxLength: 30, placeholder: "category" });
      ca.setAttribute("list", cats.id);
      f.append(ti, du, ca, Object.assign(el("button", "appBtn", "keep"), { type: "submit" }), button("appBtn", "cancel", () => ((editing = null), paint())));
      f.addEventListener("submit", (e) => {
        e.preventDefault();
        if (!ti.value.trim()) return;
        tasks.put({ ...t, title: ti.value.trim(), due: isDay(du.value) ? du.value : "", cat: ca.value.trim() }, t.id);
        editing = null;
        paint();
      });
      li.append(f);
      window.setTimeout(() => ti.focus());
      return li;
    }
    const name = button("taskTitle", t.title, () => {
      editing = t.id;
      paint();
    });
    name.title = "edit";
    const meta = el("span", "appItemMeta");
    const late = t.due && !t.done && t.due < today();
    meta.textContent = [t.cat, t.due ? (t.due === today() ? "today" : late ? `was due ${t.due}` : t.due) : "", t.done && t.doneAt ? `done ${new Date(t.doneAt).toLocaleDateString()}` : ""].filter(Boolean).join(" · ");
    if (late) meta.dataset.late = "true";
    li.append(name, meta);
    const acts = el("span", "taskActs");
    if (!t.done)
      acts.append(
        button("appBtn", "focus", () => {
          timer.focusOn(t.title);
          openApp("timer");
        }),
      );
    acts.append(careful("×", () => tasks.remove(t.id), "appBtn"));
    li.append(acts);
    return li;
  };

  function paint() {
    const all = tasks.all();
    const names = [...new Set(all.map((t) => t.cat).filter(Boolean))].sort();
    cats.replaceChildren(...names.map((c) => Object.assign(el("option"), { value: c })));
    filter.replaceChildren(Object.assign(el("option", "", "every category"), { value: "*" }), ...names.map((c) => Object.assign(el("option", "", c), { value: c })));
    if (cat !== "*" && !names.includes(cat)) cat = "*";
    filter.value = cat;
    const t0 = today();
    const counts = { today: 0, open: 0, done: 0 };
    for (const t of all) {
      if (t.done) counts.done++;
      else {
        counts.open++;
        if (t.due && t.due <= t0) counts.today++;
      }
    }
    tabs.replaceChildren(
      ...(["today", "open", "done"] as View[]).map((v) => {
        const b = button("appBtn", `${v === "open" ? "all open" : v} ${counts[v] || ""}`.trim(), () => {
          view = v;
          paint();
        });
        b.setAttribute("aria-pressed", String(view === v));
        return b;
      }),
    );
    const shown = all
      .filter((t) => cat === "*" || t.cat === cat)
      .filter((t) => (view === "done" ? t.done : !t.done && (view === "open" || (t.due && t.due <= t0))))
      .sort((a, b) => (view === "done" ? b.doneAt - a.doneAt : (a.due || "9999").localeCompare(b.due || "9999") || a.at - b.at));
    list.replaceChildren(...shown.map(row));
    if (!shown.length) list.append(el("li", "appEmpty", view === "today" ? "nothing due today. tasks with today's date (or earlier) show here" : view === "done" ? "nothing done yet" : "no open tasks"));
  }
  tasks.onChange(() => {
    if (!editing) paint();
  });
  paint();
}
