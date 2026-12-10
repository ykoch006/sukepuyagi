// the calendar: a month of days, with dots for your events and the tasks due
// on them; pick a day to see it and add to it. events with a time can remind
// you while the café is open (os/reminders.ts).

import { dayOf, fromDay, isDay, isTime, monthGrid, today } from "./days";
import { cleanEvent, remindName, REMIND, type CalEvent } from "./events";
import { cleanTask, type Task } from "./tasks";
import { button, careful, el, input, statusLine, type AppCtx } from "./ui";

const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export function mountCalendar(body: HTMLElement, { vault, open: openApp }: AppCtx) {
  const events = vault.collection<CalEvent>("event", cleanEvent);
  const tasks = vault.collection<Task>("task", cleanTask);
  body.classList.add("calendarApp");
  const now = new Date();
  let year = now.getFullYear();
  let month = now.getMonth();
  let picked = today();

  const head = el("div", "calHead");
  const label = el("h3", "calMonth");
  head.append(
    button("appBtn", "‹", () => shift(-1)),
    label,
    button("appBtn", "›", () => shift(1)),
    button("appBtn", "today", () => {
      year = now.getFullYear();
      month = now.getMonth();
      picked = today();
      paint();
    }),
  );
  const grid = el("div", "calGrid");
  grid.setAttribute("role", "grid");
  const dayPane = el("div", "calDay");
  const wrap = el("div", "calBody");
  wrap.append(grid, dayPane);
  body.append(head, wrap, statusLine(vault));

  const shift = (n: number) => {
    month += n;
    if (month < 0) ((month = 11), year--);
    if (month > 11) ((month = 0), year++);
    paint();
  };

  function paintGrid() {
    label.textContent = new Date(year, month, 1).toLocaleDateString([], { month: "long", year: "numeric" });
    const byDay = new Map<string, number>();
    for (const e of events.all()) byDay.set(e.day, (byDay.get(e.day) ?? 0) + 1);
    const due = new Map<string, number>();
    for (const t of tasks.all()) if (t.due && !t.done) due.set(t.due, (due.get(t.due) ?? 0) + 1);
    const t0 = today();
    grid.replaceChildren(
      ...WEEK.map((w) => el("span", "calWeekday", w)),
      ...monthGrid(year, month)
        .flat()
        .map((d) => {
          const b = button("calCell", String(fromDay(d).getDate()), () => {
            // a day from the month either side: go to that month
            year = fromDay(d).getFullYear();
            month = fromDay(d).getMonth();
            picked = d;
            paint();
          });
          b.dataset.out = String(fromDay(d).getMonth() !== month);
          b.dataset.today = String(d === t0);
          b.setAttribute("aria-pressed", String(d === picked));
          const n = byDay.get(d) ?? 0;
          const m = due.get(d) ?? 0;
          b.setAttribute("aria-label", `${fromDay(d).toDateString()}${n ? `, ${n} event${n > 1 ? "s" : ""}` : ""}${m ? `, ${m} task${m > 1 ? "s" : ""} due` : ""}`);
          if (n || m) {
            const dots = el("span", "calDots");
            if (n) dots.append(el("i", "calDot"));
            if (m) dots.append(el("i", "calDot calTask"));
            b.append(dots);
          }
          return b;
        }),
    );
  }

  function paintDay() {
    const list = el("ul", "calList");
    const mine = events
      .all()
      .filter((e) => e.day === picked)
      .sort((a, b) => (a.time || "99").localeCompare(b.time || "99"));
    for (const e of mine) {
      const li = el("li", "calItem");
      li.dataset.deadline = String(e.deadline);
      li.append(el("span", "calTime", e.time || (e.deadline ? "due" : "all day")), el("span", "calTitle", e.title), el("span", "appItemMeta", e.remind >= 0 && e.time ? remindName(e.remind) : ""), careful("×", () => events.remove(e.id)));
      list.append(li);
    }
    const due = tasks.all().filter((t) => t.due === picked && !t.done);
    for (const t of due) {
      const li = el("li", "calItem calTaskItem");
      li.append(el("span", "calTime", "task"), button("calTitle linkish", t.title, () => openApp("tasks")));
      list.append(li);
    }
    if (!mine.length && !due.length) list.append(el("li", "appEmpty", "nothing on this day"));

    const form = el("form", "calAdd");
    const title = input("appField", { placeholder: "something on this day", maxLength: 120, required: true });
    title.setAttribute("aria-label", "event");
    const time = input("appField", { type: "time" });
    time.setAttribute("aria-label", "time");
    const remind = el("select", "appField");
    remind.setAttribute("aria-label", "reminder");
    remind.append(...[-1, ...REMIND].map((m) => Object.assign(el("option", "", remindName(m)), { value: String(m) })));
    remind.value = "15";
    const deadline = el("label", "appCheck");
    const dl = input("", { type: "checkbox" });
    deadline.append(dl, el("span", "", "deadline"));
    form.append(title, time, remind, deadline, Object.assign(el("button", "appBtn", "add"), { type: "submit" }));
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (!title.value.trim() || !isDay(picked)) return;
      events.put({ title: title.value.trim(), day: picked, time: isTime(time.value) ? time.value : "", deadline: dl.checked, remind: isTime(time.value) ? Number(remind.value) : -1 });
    });
    const heading = el("h3", "calDayName", fromDay(picked).toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" }));
    const note = el("p", "appAside", "reminders show while the café is open in a tab.");
    dayPane.replaceChildren(heading, list, form, note);
  }

  function paint() {
    if (fromDay(picked).getMonth() !== month || fromDay(picked).getFullYear() !== year) picked = dayOf(new Date(year, month, 1));
    paintGrid();
    paintDay();
  }
  events.onChange(paint);
  tasks.onChange(paint);
  paint();
  return {
    take(d: string) {
      if (!isDay(d)) return;
      year = fromDay(d).getFullYear();
      month = fromDay(d).getMonth();
      picked = d;
      paint();
    },
  };
}
