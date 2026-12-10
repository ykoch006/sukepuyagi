// mail: letters and postcards to friends. kept on the café's server for
// your account (offline delivery), shown here. the server decides who can
// write to whom: friends only, never across a block, not if mail is off.

import { friends } from "../os/friends";
import { social, type Mail } from "../os/social";
import { cassette, clean as cleanTape, playMix } from "./mixtapes";
import { button, el, type AppCtx } from "./ui";

// postcard fronts and stamps: original little scenes, drawn in css
export const DESIGNS = ["steam over a cup", "the window at dusk", "rain on the glass", "the tatami room", "garden lanterns", "the night counter"];
export const STAMPS = ["☕", "🌙", "🌧", "🍃", "🏮", "🐈"];
type Tab = "inbox" | "cards" | "archived" | "sent";

export function mountMail(body: HTMLElement, { vault, open: openApp }: AppCtx) {
  const mixes = vault.collection("mix", cleanTape);
  body.classList.add("mailApp");
  let tab: Tab = "inbox";
  let open: number | null = null;
  let writing: null | { kind: "letter" | "card" } = null;
  const tabs = el("div", "appTabs");
  const side = el("div", "mailSide");
  const main = el("div", "mailMain");
  const note = el("p", "appAside");
  note.setAttribute("aria-live", "polite");
  body.append(tabs, note, side, main);

  const tabBtn = (t: Tab, label: string) => {
    const b = button("appBtn", label, () => {
      tab = t;
      open = null;
      writing = null;
      paint();
    });
    b.setAttribute("aria-pressed", String(tab === t));
    return b;
  };
  const when = (at: number) => new Date(at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  function shown(): Mail[] {
    const m = social.state.mail;
    if (tab === "sent") return m.filter((x) => x.mine);
    if (tab === "archived") return m.filter((x) => !x.mine && x.archived);
    if (tab === "cards") return m.filter((x) => !x.mine && x.kind !== "letter");
    return m.filter((x) => !x.mine && !x.archived);
  }

  function card(m: { card: Mail["card"]; body: string }, who: string) {
    const c = el("div", "postcard");
    c.dataset.design = String(m.card?.design ?? 0);
    const front = el("div", "pcFront", DESIGNS[m.card?.design ?? 0]);
    const back = el("div", "pcBack");
    back.append(el("span", "pcStamp", STAMPS[m.card?.stamp ?? 0]), el("p", "pcText", m.body), el("span", "pcWho", who));
    c.append(front, back);
    return c;
  }

  function compose(kind: "letter" | "card") {
    const pals = friends.list.filter((f) => f.state === "friend");
    const box = el("div", "mailCompose");
    if (!pals.length) {
      box.append(el("p", "appAside", "add a friend in regulars first: mail goes to friends only."));
      return box;
    }
    const to = el("select", "appField");
    to.setAttribute("aria-label", "to");
    for (const f of pals) to.append(Object.assign(el("option", "", f.name), { value: f.publicId }));
    const text = el("textarea", "appField mailText");
    text.maxLength = kind === "card" ? 280 : 2000;
    text.placeholder = kind === "card" ? "a few words on the back…" : "dear…";
    text.setAttribute("aria-label", "message");
    let design = 0;
    let stamp = 0;
    const extra = el("div", "appTools");
    const preview = el("div");
    const repaint = () => preview.replaceChildren(card({ card: { design, stamp }, body: text.value || "…" }, "from you"));
    if (kind === "card") {
      const d = el("select", "appField");
      d.setAttribute("aria-label", "picture");
      DESIGNS.forEach((n, i) => d.append(Object.assign(el("option", "", n), { value: String(i) })));
      d.addEventListener("change", () => ((design = Number(d.value)), repaint()));
      const s = el("select", "appField");
      s.setAttribute("aria-label", "stamp");
      STAMPS.forEach((n, i) => s.append(Object.assign(el("option", "", `stamp ${n}`), { value: String(i) })));
      s.addEventListener("change", () => ((stamp = Number(s.value)), repaint()));
      text.addEventListener("input", repaint);
      extra.append(d, s);
      repaint();
    }
    const go = button("appBtn", kind === "card" ? "send postcard" : "send letter", () => {
      social.mail({ a: "send", to: to.value, kind, body: text.value, design, stamp });
      writing = null;
    });
    box.append(el("label", "appAside", "to"), to, extra, text, kind === "card" ? preview : el("span"), go);
    return box;
  }

  function paint() {
    const st = social.state;
    tabs.replaceChildren(
      tabBtn("inbox", `inbox${social.unread() ? ` (${social.unread()})` : ""}`),
      tabBtn("cards", "postcards & tapes"),
      tabBtn("archived", "archived"),
      tabBtn("sent", "sent"),
      button("appBtn", "write a letter", () => ((writing = { kind: "letter" }), paint())),
      button("appBtn", "send a postcard", () => ((writing = { kind: "card" }), paint())),
      button("appBtn appQuiet", st.off ? "mail is off: turn on" : "turn mail off", () => social.mail({ a: "off", off: !st.off })),
    );
    if (!friends.signedIn()) {
      note.textContent = "sign in to send and get mail.";
      side.replaceChildren();
      main.replaceChildren();
      return;
    }
    note.textContent = st.said || (st.off ? "mail is off: friends can't write to you." : "");
    const list = shown();
    side.replaceChildren(
      ...(list.length
        ? list.map((m) => {
            const b = button("mailItem", "", () => {
              open = m.id;
              writing = null;
              if (!m.mine && !m.read) social.mail({ a: "read", id: m.id });
              paint();
            });
            b.dataset.unread = String(!m.mine && !m.read);
            b.setAttribute("aria-pressed", String(open === m.id));
            b.append(el("strong", "", `${m.kind === "card" ? "✉ " : m.kind === "tape" ? "📼 " : ""}${m.mine ? `to ${m.to.name}` : m.from.name}`), el("span", "", `${m.body.slice(0, 40)}${m.body.length > 40 ? "…" : ""}`), el("small", "", when(m.at)));
            return b;
          })
        : [el("p", "appAside", tab === "sent" ? "nothing sent yet." : "nothing here.")]),
    );
    if (writing) return main.replaceChildren(compose(writing.kind));
    const m = st.mail.find((x) => x.id === open);
    if (!m) return main.replaceChildren(el("p", "appAside", "pick a letter to read it."));
    const head = el("p", "appAside", `${m.mine ? `to ${m.to.name}` : `from ${m.from.name}`} · ${when(m.at)}`);
    const tape = m.kind === "tape" ? cleanTape(m.card) : null;
    const content = m.kind === "card" ? card(m, m.mine ? "from you" : `from ${m.from.name}`) : Object.assign(el("pre", "mailBody"), { textContent: m.body });
    if (tape) {
      const t = el("div", "mixEdit");
      const ol = el("ol", "mixTracks");
      ol.append(...tape.tracks.map((x) => el("li", "", x.title)));
      const keep = el("div", "appTools");
      keep.append(
        button("appBtn", "put it on in the café", () => playMix(tape)),
        button("appBtn", "keep it in my mixtapes", () => {
          const it = mixes.put(tape);
          if (it) openApp("mixtapes", it.id);
        }),
      );
      t.append(cassette(tape), el("h3", "", tape.name), ol, keep);
      main.replaceChildren(el("p", "appAside", `${m.mine ? `to ${m.to.name}` : `from ${m.from.name}`} · ${when(m.at)}`), t, content);
    }
    const acts = el("div", "appTools");
    if (!m.mine) {
      acts.append(
        button("appBtn", m.archived ? "back to inbox" : "archive", () => social.mail({ a: m.archived ? "unarchive" : "archive", id: m.id })),
        button("appBtn", "reply", () => ((writing = { kind: "letter" }), paint())),
        button("appBtn appQuiet", "report", () => confirm("report this to the café's admins? they'll see what it says.") && social.report("mail", m.id)),
      );
    }
    acts.append(
      button("appBtn appQuiet", "delete", () => {
        if (!confirm("delete this? it goes from your mail (the other side keeps their copy).")) return;
        social.mail({ a: "delete", id: m.id });
        open = null;
      }),
    );
    if (tape) main.append(acts);
    else main.replaceChildren(head, content, acts);
  }
  social.on(paint);
  friends.on(paint);
  if (friends.signedIn()) social.mail({ a: "box" });
  paint();
}
