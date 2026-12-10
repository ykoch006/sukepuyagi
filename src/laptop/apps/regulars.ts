// regulars: your friends, who's in, what they're up to, and your own status.
// friends see your status and which table you're at; nobody else does.
// "invisible" shows you as out to everyone (the server sees to it).

import { friends, type Avail } from "../os/friends";
import { button, el, type AppCtx } from "./ui";

const AVAILS: [Avail, string][] = [
  ["around", "around"],
  ["busy", "busy: don't mind me"],
  ["away", "away for a bit"],
  ["invisible", "invisible (ghost mode)"],
];

export function mountRegulars(body: HTMLElement, _ctx: AppCtx) {
  body.classList.add("regApp");
  const me = el("div", "regMe");
  const avail = el("select", "appField");
  avail.setAttribute("aria-label", "your status");
  for (const [v, n] of AVAILS) avail.append(Object.assign(el("option", "", n), { value: v }));
  const text = el("input", "appField");
  text.placeholder = "what are you up to? (friends see this)";
  text.maxLength = 60;
  text.setAttribute("aria-label", "status message");
  const save = () => friends.setStatus({ avail: avail.value as Avail, text: text.value });
  avail.addEventListener("change", save);
  text.addEventListener("change", save);
  me.append(avail, text);
  const note = el("p", "appAside");
  note.setAttribute("aria-live", "polite");
  const lists = el("div", "regLists");
  body.append(me, note, lists);

  const section = (title: string, rows: HTMLElement[]) => {
    if (!rows.length) return [];
    const h = el("h3", "regHead", title);
    const ul = el("ul", "regList");
    ul.append(...rows);
    return [h, ul];
  };
  const row = (main: string, sub: string, ...actions: HTMLElement[]) => {
    const li = el("li", "regRow");
    const who = el("div", "regWho");
    who.append(el("span", "regName", main));
    if (sub) who.append(el("span", "regSub", sub));
    const acts = el("div", "regActs");
    acts.append(...actions);
    li.append(who, acts);
    return li;
  };
  const act = (label: string, f: { publicId: string }, a: "ask" | "remove" | "block" | "unblock" | "join" | "knock", sure?: string) =>
    button("appBtn", label, () => {
      if (sure && !confirm(sure)) return;
      friends.ask({ a, publicId: f.publicId });
    });

  function paint() {
    if (document.activeElement !== text) text.value = friends.status.text;
    avail.value = friends.status.avail;
    if (!friends.signedIn()) {
      note.textContent = "sign in to keep a friends list. your status still shows nowhere until then.";
      lists.replaceChildren();
      return;
    }
    note.textContent = friends.problem || (friends.known ? "" : "asking the café…");
    const L = friends.list;
    const mine = L.filter((f) => f.state === "friend").sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
    const known = new Set(L.map((f) => f.name));
    const here = friends.here().filter((p) => !known.has(p.name));
    const familiar = friends.familiar.filter((f) => !L.some((x) => x.publicId === f.publicId));
    lists.replaceChildren(
      ...section(
        "would like to sit with you",
        friends.knocks.map((k) =>
          row(k.name, `at the ${k.table}`, button("appBtn", "yes, come over", () => friends.answer(k.publicId, true)), button("appBtn", "not now", () => friends.answer(k.publicId, false))),
        ),
      ),
      ...section(
        "asking to be friends",
        L.filter((f) => f.state === "in").map((f) => row(f.name, "", act("accept", f, "ask"), act("no thanks", f, "remove"), act("block", f, "block", `block ${f.name}? they won't be able to ask again.`))),
      ),
      ...section(
        `friends (${mine.filter((f) => f.online).length} in)`,
        mine.map((f) =>
          row(
            f.name,
            f.online ? [f.avail === "around" ? "in the café" : f.avail, f.where && `at the ${f.where}`, f.text && `“${f.text}”`].filter(Boolean).join(" · ") : "not in",
            ...(f.where ? [act("join", f, "join"), act("ask to sit", f, "knock")] : []),
            act("remove", f, "remove", `remove ${f.name} from your friends?`),
            act("block", f, "block", `block ${f.name}?`),
          ),
        ),
      ),
      ...section(
        "asked",
        L.filter((f) => f.state === "out").map((f) => row(f.name, "waiting for them", act("cancel", f, "remove"))),
      ),
      ...section(
        "familiar faces",
        familiar.map((f) => row(f.name, `about ${f.minutes < 90 ? `${f.minutes} min` : `${Math.round(f.minutes / 60)} h`} at the same table lately`, act("add friend", f, "ask"))),
      ),
      ...section(
        "here now",
        here.map((p) =>
          row(
            p.name,
            "",
            button("appBtn", "add friend", () => friends.ask({ a: "ask", peer: p.id })),
          ),
        ),
      ),
      ...section(
        "blocked",
        L.filter((f) => f.state === "block").map((f) => row(f.name, "", act("unblock", f, "unblock"))),
      ),
    );
    if (!lists.childElementCount) lists.append(el("p", "appAside", "no friends yet. people in the café show up under “here now” to add."));
  }
  friends.on(paint);
  // the room changes without telling this window: look again now and then
  window.setInterval(() => body.isConnected && !body.closest("[hidden]") && paint(), 5000);
  paint();
}
