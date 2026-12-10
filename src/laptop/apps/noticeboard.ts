// the noticeboard: announcements and events from the café's admins. an
// event can go in your calendar with a reminder. admins also post here and
// look at reports (the server checks the account's role for both).

import { cleanEvent, type CalEvent } from "./events";
import { social } from "../os/social";
import { button, el, type AppCtx } from "./ui";

const pad = (n: number) => String(n).padStart(2, "0");
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function mountNoticeboard(body: HTMLElement, { vault }: AppCtx) {
  body.classList.add("nbApp");
  const events = vault.collection<CalEvent>("event", cleanEvent);
  const note = el("p", "appAside");
  note.setAttribute("aria-live", "polite");
  const list = el("div", "nbList");
  const admin = el("div", "nbAdmin");
  body.append(note, list, admin);

  function adminTools() {
    const title = el("input", "appField");
    title.maxLength = 80;
    title.placeholder = "title";
    title.setAttribute("aria-label", "notice title");
    const text = el("textarea", "appField");
    text.maxLength = 1000;
    text.placeholder = "what's happening";
    text.setAttribute("aria-label", "notice text");
    const when = el("input", "appField");
    when.type = "datetime-local";
    when.setAttribute("aria-label", "event time (optional)");
    const post = button("appBtn", "post notice", () => {
      const t = when.value ? new Date(when.value).getTime() : null;
      social.admin({ a: "notice", title: title.value, body: text.value, eventAt: t && Number.isFinite(t) ? t : null });
      title.value = text.value = when.value = "";
    });
    const reports = el("div", "nbReports");
    const st = social.state;
    reports.append(
      el("h3", "regHead", `reports (${st.reports.length})`),
      button("appBtn", "look at reports", () => social.admin({ a: "reports" })),
      ...st.reports.map((r) => {
        const row = el("div", "regRow");
        const what = r.kind === "note" ? `note by ${r.snapshot?.by}: “${r.snapshot?.text}”` : `${r.snapshot?.kind ?? "mail"}: “${String(r.snapshot?.body ?? "").slice(0, 200)}”`;
        row.append(el("span", "regWho", what), button("appBtn", "done", () => social.admin({ a: "close", id: r.id })));
        return row;
      }),
    );
    admin.replaceChildren(el("h3", "regHead", "post a notice (admins)"), title, text, when, post, reports);
  }

  function paint() {
    const st = social.state;
    note.textContent = st.said;
    list.replaceChildren(
      ...(st.notices.length
        ? st.notices.map((n) => {
            const c = el("article", "nbNotice");
            c.append(el("h3", "", n.title));
            if (n.eventAt) c.append(el("p", "nbWhen", new Date(n.eventAt).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })));
            if (n.body) c.append(Object.assign(el("p", "nbBody"), { textContent: n.body }));
            const acts = el("div", "appTools");
            if (n.eventAt && n.eventAt > Date.now()) {
              const d = new Date(n.eventAt);
              const day = dayOf(d);
              const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
              const have = events.all().some((e) => e.title === n.title && e.day === day && e.time === time);
              acts.append(
                button("appBtn", have ? "in your calendar" : "remind me", () => {
                  if (have) return;
                  events.put({ title: n.title.slice(0, 80), day, time, deadline: false, remind: 15 });
                  social.say("added to your calendar, with a reminder 15 minutes before.");
                  paint();
                }),
              );
            }
            if (st.admin) acts.append(button("appBtn appQuiet", "take down (admin)", () => confirm("take this notice down?") && social.admin({ a: "unnotice", id: n.id })));
            c.append(acts);
            return c;
          })
        : [el("p", "appAside", "no notices right now.")]),
    );
    if (st.admin) adminTools();
    else admin.replaceChildren();
  }
  social.on(paint);
  paint();
}
