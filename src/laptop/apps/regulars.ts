// regulars: the people you know at the café, each with their look and their
// profile. down the side: you, then friends, people asking, familiar faces
// and whoever's here now; pick one to see them drawn, what they've said
// about themselves, and what you can do (join, knock, add, block). your own
// entry is where you keep your status and your profile.
// friends see your status and which table you're at; nobody else does.
// "invisible" shows you as out to everyone (the server sees to it).

import { DEFAULT_LOOK, type Appearance } from "../../cafe/character";
import { drawThumbs, type Framing } from "../../cafe/thumbs";
import { ACTIVITY_MAX, BIO_MAX, cleanProfile, INTERESTS_MAX, LANGUAGES_MAX } from "../../../shared/profile";
import { friends, type Avail, type Friend } from "../os/friends";
import { profiles, type Seen, type Who } from "../os/profiles";
import { button, el, type AppCtx } from "./ui";

const AVAILS: [Avail, string][] = [
  ["around", "around"],
  ["busy", "busy: don't mind me"],
  ["away", "away for a bit"],
  ["invisible", "invisible (ghost mode)"],
];

// one entry down the side
type Entry = { who: Who; name: string; sub: string; group: string; friend?: Friend; actions: () => HTMLElement[] };

// portraits: one canvas per person and framing, kept between repaints and
// drawn again only when their look changes
const faces = new Map<string, { canvas: HTMLCanvasElement; key: string }>();
function portrait(who: Who, framing: Framing, look: Appearance | null, cls: string) {
  const id = `${framing}:${who}`;
  let f = faces.get(id);
  if (!f) faces.set(id, (f = { canvas: el("canvas", cls), key: "" }));
  const key = JSON.stringify(look ?? DEFAULT_LOOK);
  if (f.key !== key) {
    f.key = key;
    // a cleared canvas is one still to draw (drawn ones are 128 wide)
    f.canvas.width = 0;
  }
  f.canvas.dataset.empty = String(!look);
  return f;
}
function drawPending() {
  const jobs: [HTMLCanvasElement, Appearance, Framing][] = [];
  for (const [id, f] of faces) if (f.canvas.isConnected && f.canvas.width !== 128) jobs.push([f.canvas, JSON.parse(f.key), id.startsWith("head:") ? "head" : "body"]);
  if (jobs.length) drawThumbs(jobs);
}

const hours = (m: number) => (m < 90 ? `${m} min` : `${Math.round(m / 60)} h`);
const timeLine = (p: Seen | null | undefined) => (p && p.days !== null && p.minutes !== null ? `${p.days} day${p.days === 1 ? "" : "s"}, ${hours(p.minutes)} here` : "");
const where = (f: Friend) =>
  f.online ? [f.home ? "at home" : f.avail === "around" ? "in the café" : f.avail, f.home && f.avail !== "around" && f.avail, f.where && `at the ${f.where}`, f.invited && "invited you over"].filter(Boolean).join(" · ") : f.invited ? "not in · invited you over" : "not in";

export function mountRegulars(body: HTMLElement, _ctx: AppCtx) {
  body.classList.add("regApp");
  const side = el("nav", "regSide");
  side.setAttribute("aria-label", "people");
  const pane = el("div", "regPane");
  const note = el("p", "appAside regNote");
  note.setAttribute("aria-live", "polite");
  body.append(side, pane, note);
  let picked: Who = "me";
  let said = "";
  // your profile, while you're editing it (kept across repaints)
  let draft: { bio: string; activity: string; interests: string; languages: string; showTime: boolean } | null = null;

  const act = (label: string, f: { publicId: string }, a: "ask" | "remove" | "block" | "unblock" | "join" | "knock" | "visit" | "invite", sure?: string) =>
    button("appBtn", label, () => {
      if (sure && !confirm(sure)) return;
      friends.ask({ a, publicId: f.publicId });
    });

  function entries(): Entry[] {
    const out: Entry[] = [{ who: "me", name: "you", sub: AVAILS.find(([v]) => v === friends.status.avail)?.[1] ?? "", group: "", actions: () => [] }];
    const here = friends.here();
    if (!friends.signedIn()) {
      for (const p of here) out.push({ who: `peer:${p.id}`, name: p.name, sub: "here now", group: "here now", actions: () => [] });
      return out;
    }
    const L = friends.list;
    for (const r of friends.rings)
      out.push({ who: r.publicId, name: r.name, sub: "ringing your bell", group: "at your door", actions: () => [button("appBtn", "let them in", () => friends.letIn(r.publicId, true)), button("appBtn", "not now", () => friends.letIn(r.publicId, false))] });
    for (const k of friends.knocks)
      out.push({ who: k.publicId, name: k.name, sub: `at the ${k.table}`, group: "would like to sit with you", actions: () => [button("appBtn", "yes, come over", () => friends.answer(k.publicId, true)), button("appBtn", "not now", () => friends.answer(k.publicId, false))] });
    for (const f of L.filter((f) => f.state === "in"))
      out.push({ who: f.publicId, name: f.name, sub: "asking to be friends", group: "asking to be friends", friend: f, actions: () => [act("accept", f, "ask"), act("no thanks", f, "remove"), act("block", f, "block", `block ${f.name}? they won't be able to ask again.`)] });
    const mine = L.filter((f) => f.state === "friend").sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
    for (const f of mine)
      out.push({
        who: f.publicId,
        name: f.name,
        sub: where(f),
        group: `friends (${mine.filter((x) => x.online).length} in)`,
        friend: f,
        actions: () => [
          ...(f.where ? [act("join", f, "join"), act("ask to sit", f, "knock")] : []),
          ...(f.home ? [act(f.invited ? "go over" : f.home === "friends" ? "ring their bell" : "visit", f, "visit")] : []),
          act("invite over", f, "invite"),
          act("remove", f, "remove", `remove ${f.name} from your friends?`), act("block", f, "block", `block ${f.name}?`)],
      });
    for (const f of L.filter((f) => f.state === "out")) out.push({ who: f.publicId, name: f.name, sub: "waiting for them", group: "asked", friend: f, actions: () => [act("cancel", f, "remove")] });
    for (const f of friends.familiar.filter((f) => !L.some((x) => x.publicId === f.publicId)))
      out.push({ who: f.publicId, name: f.name, sub: `${hours(f.minutes)} at your table lately`, group: "familiar faces", actions: () => [act("add friend", f, "ask")] });
    const known = new Set(L.map((f) => f.name));
    for (const p of here.filter((p) => !known.has(p.name)))
      out.push({ who: `peer:${p.id}`, name: p.name, sub: "here now", group: "here now", actions: () => [button("appBtn", "add friend", () => friends.ask({ a: "ask", peer: p.id }))] });
    for (const f of L.filter((f) => f.state === "block")) out.push({ who: f.publicId, name: f.name, sub: "blocked", group: "blocked", friend: f, actions: () => [act("unblock", f, "unblock")] });
    return out;
  }

  function paintSide(list: Entry[]) {
    const kids: HTMLElement[] = [];
    let group = "-";
    for (const e of list) {
      if (e.group !== group) {
        group = e.group;
        if (group) kids.push(el("h3", "regHead", group));
      }
      // blocked people's looks aren't asked for
      const p = e.group === "blocked" ? null : profiles.get(e.who);
      const b = button("regItem", "", () => {
        picked = e.who;
        said = "";
        paint();
      });
      b.setAttribute("aria-pressed", String(picked === e.who));
      const who = el("span", "regWho");
      who.append(el("span", "regName", e.name), el("span", "regSub", e.sub));
      b.append(portrait(e.who, "head", p?.look ?? null, "regFace").canvas, who);
      if (e.friend?.online) b.dataset.online = "true";
      kids.push(b);
    }
    side.replaceChildren(...kids);
  }

  const top = (who: Who, name: string, p: Seen | null | undefined, ...lines: (string | false | null | undefined)[]) => {
    const head = el("header", "regTop");
    const words = el("div", "regIntro");
    words.append(el("h3", "regBig", name));
    for (const [i, l] of lines.entries()) if (l) words.append(el("p", i === 1 ? "regActivity" : "regSub", l));
    head.append(portrait(who, "body", p?.look ?? null, "regFigure").canvas, words);
    return head;
  };

  // what someone's said about themselves, and their look
  function card(e: Entry, p: Seen | null | undefined) {
    const c = el("article", "regCard");
    const f = e.friend;
    const status = f?.state === "friend" ? [where(f), f.text && `“${f.text}”`].filter(Boolean).join(" · ") : e.sub;
    c.append(top(e.who, p?.name ?? e.name, p, [p?.title?.replace(/-/g, " "), timeLine(p)].filter(Boolean).join(" · "), p?.activity && `usually ${p.activity}`, status));
    if (p === undefined) c.append(el("p", "appAside", "asking the café…"));
    else if (p === null) c.append(el("p", "appAside", e.group === "blocked" ? "blocked." : "no profile to show."));
    else if (p.guest) c.append(el("p", "appAside", "a guest: no profile till they sign in."));
    else {
      if (p.bio) c.append(el("p", "regBio", p.bio));
      const tagRow = (label: string, list: string[]) => {
        if (!list.length) return;
        const row = el("div", "regTags");
        row.append(el("span", "regLabel", label), ...list.map((t) => el("span", "regTag", t)));
        c.append(row);
      };
      tagRow("into", p.interests);
      tagRow("speaks", p.languages);
      if (!p.bio && !p.interests.length && !p.languages.length && !p.activity) c.append(el("p", "appAside", "they haven't said anything about themselves yet."));
    }
    const acts = e.actions();
    if (acts.length) {
      const row = el("div", "appTools regActs");
      row.append(...acts);
      c.append(row);
    }
    return c;
  }

  // you: status for friends, and the profile everyone can see
  function mine(p: Seen | null | undefined) {
    const c = el("article", "regCard");
    c.append(top("me", p?.name ?? "you", p, [p?.title?.replace(/-/g, " "), timeLine(p)].filter(Boolean).join(" · "), p?.activity && `usually ${p.activity}`, "change your look in the wardrobe."));

    const avail = el("select", "appField");
    avail.setAttribute("aria-label", "your status");
    for (const [v, n] of AVAILS) avail.append(Object.assign(el("option", "", n), { value: v }));
    avail.value = friends.status.avail;
    const text = el("input", "appField");
    text.placeholder = "what are you up to? (friends see this)";
    text.maxLength = 60;
    text.value = friends.status.text;
    text.setAttribute("aria-label", "status message");
    const setStatus = () => friends.setStatus({ avail: avail.value as Avail, text: text.value });
    avail.addEventListener("change", setStatus);
    text.addEventListener("change", setStatus);
    const status = el("div", "regStatus");
    status.append(avail, text);
    c.append(el("h3", "regHead", "status · friends see this"), status);

    if (!friends.signedIn()) {
      c.append(el("p", "appAside", "sign in to keep a profile and a friends list. your status shows nowhere until then."));
      return c;
    }
    if (p === undefined) {
      c.append(el("p", "appAside", "asking the café…"));
      return c;
    }
    const d = (draft ??= { bio: p?.bio ?? "", activity: p?.activity ?? "", interests: (p?.interests ?? []).join(", "), languages: (p?.languages ?? []).join(", "), showTime: p?.showTime ?? false });
    const field = (label: string, input: HTMLInputElement | HTMLTextAreaElement, key: "bio" | "activity" | "interests" | "languages") => {
      const l = el("label", "regField");
      input.value = d[key];
      input.addEventListener("input", () => (d[key] = input.value));
      l.append(el("span", "regLabel", label), input);
      return l;
    };
    const bio = el("textarea", "appField");
    bio.maxLength = BIO_MAX;
    bio.rows = 3;
    bio.placeholder = "a few lines about you";
    const activity = el("input", "appField");
    activity.maxLength = ACTIVITY_MAX;
    activity.placeholder = "studying, drawing, reading…";
    const interests = el("input", "appField");
    interests.maxLength = 200;
    interests.placeholder = `up to ${INTERESTS_MAX}, with commas: tea, jazz, film`;
    const languages = el("input", "appField");
    languages.maxLength = 130;
    languages.placeholder = `up to ${LANGUAGES_MAX}: english, 日本語`;
    const time = el("label", "appCheck");
    const tick = el("input");
    tick.type = "checkbox";
    tick.checked = d.showTime;
    tick.addEventListener("change", () => (d.showTime = tick.checked));
    time.append(tick, el("span", "", "show how long I've been coming here"));
    const save = button("appBtn", "save profile", () => {
      const next = cleanProfile({ bio: d.bio, activity: d.activity, interests: d.interests, languages: d.languages, showTime: d.showTime });
      profiles.save(next);
      // the form keeps what was saved, tidied the way the server keeps it
      draft = { ...next, interests: next.interests.join(", "), languages: next.languages.join(", ") };
      said = "saved.";
      (document.activeElement as HTMLElement | null)?.blur();
      paint();
    });
    const form = el("div", "regEdit");
    form.append(field("about", bio, "bio"), field("usually here", activity, "activity"), field("into", interests, "interests"), field("speaks", languages, "languages"), time, save);
    c.append(el("h3", "regHead", "profile · anyone can see this"), form);
    return c;
  }

  function paint() {
    const list = entries();
    if (!list.some((e) => e.who === picked)) picked = "me";
    paintSide(list);
    note.textContent = profiles.problem || friends.problem || said || (friends.signedIn() && !friends.known ? "asking the café…" : "");
    // typing in your profile or status: don't pull the form out from under you
    const typing = pane.contains(document.activeElement);
    if (!typing) {
      const e = list.find((x) => x.who === picked)!;
      const p = e.group === "blocked" ? null : profiles.get(e.who);
      pane.replaceChildren(picked === "me" ? mine(p) : card(e, p));
    }
    drawPending();
  }
  friends.on(paint);
  profiles.on(paint);
  // the room changes without telling this window: look again now and then
  window.setInterval(() => body.isConnected && !body.closest("[hidden]") && paint(), 5000);
  paint();
}
