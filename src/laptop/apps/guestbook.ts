// the guestbook: the café pegboard's notes, in a window. write one, take
// yours down, report one. the pegboard keeps the latest thirty.

import { social } from "../os/social";
import { button, el, type AppCtx } from "./ui";

const COLORS = ["#f4e27a", "#f4a8b8", "#a8d8f0", "#b8e0a0", "#f4c890"];

export function mountGuestbook(body: HTMLElement, _ctx: AppCtx) {
  body.classList.add("gbApp");
  const form = el("div", "appTools");
  const text = el("input", "appField");
  text.maxLength = 90;
  text.placeholder = "leave a note on the pegboard";
  text.setAttribute("aria-label", "note");
  let color = 0;
  const swatches = COLORS.map((c, i) => {
    const b = button("gbSwatch", "", () => {
      color = i;
      swatches.forEach((s, j) => s.setAttribute("aria-pressed", String(j === i)));
    });
    b.style.background = c;
    b.setAttribute("aria-label", `colour ${i + 1}`);
    b.setAttribute("aria-pressed", String(i === 0));
    return b;
  });
  const post = () => {
    if (!text.value.trim()) return;
    social.send({ t: "note", text: text.value, color, pin: false });
    text.value = "";
  };
  text.addEventListener("keydown", (e) => e.key === "Enter" && post());
  form.append(text, ...swatches, button("appBtn", "pin it up", post));
  const note = el("p", "appAside");
  note.setAttribute("aria-live", "polite");
  const wall = el("div", "gbWall");
  body.append(form, note, wall);

  function paint() {
    const st = social.state;
    note.textContent = st.said;
    const notes = [...st.notes].reverse();
    wall.replaceChildren(
      ...(notes.length
        ? notes.map((n) => {
            const c = el("article", "gbNote");
            c.style.background = COLORS[n.color] ?? COLORS[0];
            c.append(el("p", "", n.text || "(a drawing)"), el("small", "", `${n.by} · ${new Date(n.at).toLocaleDateString([], { day: "numeric", month: "short" })}`));
            const acts = el("div", "gbActs");
            if (n.mine === social.me()) acts.append(button("appBtn appQuiet", "take down", () => social.send({ t: "unnote", id: n.id })));
            else acts.append(button("appBtn appQuiet", "report", () => confirm("report this note to the café's admins?") && social.report("note", n.id)));
            if (st.admin && n.mine !== social.me()) acts.append(button("appBtn appQuiet", "remove (admin)", () => social.admin({ a: "unnote", id: n.id })));
            c.append(acts);
            return c;
          })
        : [el("p", "appAside", "the pegboard's empty. be the first.")]),
    );
  }
  social.on(paint);
  paint();
}
