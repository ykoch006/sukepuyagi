// mixtapes: name one, pick tracks (the café's tapes, or songs it's played
// lately), put them in order, make a cover, keep it with your things, put
// it on in the café, or send it to a friend in the mail.

import TRACKS from "../../../shared/tracks.json";
import { cleanMix, moveTrack, MAX_TRACKS, PATTERNS, type Mixtape, type Track } from "../../../shared/mixtape";
import { friends } from "../os/friends";
import { musicHub, youtubeId } from "../os/musichub";
import { social } from "../os/social";
import { button, el, statusLine, type AppCtx } from "./ui";

const TAPES = new Set(TRACKS.map((t) => t.id));
export const clean = (r: any) => cleanMix(r, TAPES);
const fresh = (): Mixtape => ({ name: "", tracks: [], cover: { color: "#c98f8f", ink: "#1a1a22", pattern: 0, label: "" } });

// a little cassette, drawn in css from the cover
export function cassette(m: Mixtape) {
  const c = el("div", "tape");
  c.dataset.pattern = PATTERNS[m.cover.pattern];
  c.style.setProperty("--tape", m.cover.color);
  c.style.setProperty("--tapeInk", m.cover.ink);
  const label = el("div", "tapeLabel", m.cover.label || m.name || "untitled mix");
  c.append(label, el("div", "tapeReels"));
  return c;
}

export function playMix(m: Mixtape) {
  for (const t of m.tracks)
    if (t.kind === "tape") musicHub.queue("tape", t.id);
    else musicHub.queue("yt", t.id, { id: t.id, title: t.title, channel: t.channel ?? "", len: t.len ?? 0 });
}

export function mountMixtapes(body: HTMLElement, { vault }: AppCtx) {
  const mixes = vault.collection<Mixtape>("mix", clean);
  body.classList.add("mixApp");
  let editing: (Mixtape & { id?: string }) | null = null;
  const side = el("div", "mixSide");
  const main = el("div", "mixMain");
  const note = el("p", "appAside");
  note.setAttribute("aria-live", "polite");
  body.append(side, main, note, statusLine(vault));

  function editor(m: Mixtape & { id?: string }) {
    const name = el("input", "appField");
    name.placeholder = "name your mixtape";
    name.maxLength = 40;
    name.value = m.name;
    name.setAttribute("aria-label", "mixtape name");
    name.addEventListener("input", () => (m.name = name.value));
    // the cover
    const color = el("input");
    color.type = "color";
    color.value = m.cover.color;
    color.setAttribute("aria-label", "cover colour");
    const ink = el("input");
    ink.type = "color";
    ink.value = m.cover.ink;
    ink.setAttribute("aria-label", "label ink");
    const pattern = el("select", "appField");
    pattern.setAttribute("aria-label", "cover pattern");
    PATTERNS.forEach((p, i) => pattern.append(Object.assign(el("option", "", p), { value: String(i) })));
    pattern.value = String(m.cover.pattern);
    const label = el("input", "appField");
    label.maxLength = 24;
    label.placeholder = "label (optional)";
    label.value = m.cover.label;
    label.setAttribute("aria-label", "cover label");
    const preview = el("div");
    const repaint = () => {
      m.cover = { color: color.value, ink: ink.value, pattern: Number(pattern.value), label: label.value };
      preview.replaceChildren(cassette(m));
    };
    for (const x of [color, ink, label]) x.addEventListener("input", repaint);
    pattern.addEventListener("change", repaint);
    repaint();
    const cover = el("div", "appTools");
    cover.append(color, ink, pattern, label);

    // the tracks, in order
    const list = el("ol", "mixTracks");
    const paintTracks = () =>
      list.replaceChildren(
        ...m.tracks.map((t, i) => {
          const li = el("li", "regRow");
          li.append(
            el("span", "regWho", `${t.title}${t.kind === "tape" ? " · café tape" : ""}`),
            button("appBtn", "↑", () => ((Object.assign(m, moveTrack(m, i, -1))), paintTracks())),
            button("appBtn", "↓", () => ((Object.assign(m, moveTrack(m, i, 1))), paintTracks())),
            button("appBtn appQuiet", "remove", () => (m.tracks.splice(i, 1), paintTracks())),
          );
          li.querySelectorAll("button")[0].setAttribute("aria-label", `move ${t.title} up`);
          li.querySelectorAll("button")[1].setAttribute("aria-label", `move ${t.title} down`);
          return li;
        }),
      );
    paintTracks();
    // what can go on it
    const pick = el("select", "appField");
    pick.setAttribute("aria-label", "add a track");
    const pool: Track[] = [
      ...TRACKS.map((t) => ({ kind: "tape" as const, id: t.id, title: t.name })),
      ...musicHub.played.filter((p) => p.kind === "yt").map((p) => ({ kind: "yt" as const, id: p.id, title: p.title, channel: p.channel, len: p.len })),
    ].filter((t, i, a) => a.findIndex((x) => x.id === t.id) === i);
    pick.append(Object.assign(el("option", "", "add a track…"), { value: "" }));
    pool.forEach((t, i) => pick.append(Object.assign(el("option", "", `${t.title}${t.kind === "tape" ? " (café tape)" : ""}`), { value: String(i) })));
    pick.addEventListener("change", () => {
      const t = pool[Number(pick.value)];
      pick.value = "";
      if (!t) return;
      if (m.tracks.length >= MAX_TRACKS) return void (note.textContent = `${MAX_TRACKS} tracks at most.`);
      add(t);
    });
    const add = (t: Track) => {
      if (m.tracks.length >= MAX_TRACKS) return void (note.textContent = `${MAX_TRACKS} tracks at most.`);
      m.tracks.push(t);
      note.textContent = `added “${t.title}”.`;
      paintTracks();
    };
    // any youtube song: search for it, or paste its link
    const find = el("form", "mixFind");
    const q = el("input", "appField");
    q.placeholder = "search youtube, or paste a link";
    q.maxLength = 200;
    q.setAttribute("aria-label", "search youtube or paste a link");
    find.append(q, Object.assign(button("appBtn", "find", () => {}), { type: "submit" }));
    const results = el("ul", "mixResults");
    let asked = "";
    let wanted: string | null = null;
    const found = (said: string, items: { id: string; title: string; channel: string; len: number }[], error?: string) => {
      if (said !== asked) return;
      const yt = (v: (typeof items)[number]): Track => ({ kind: "yt", id: v.id, title: v.title, channel: v.channel, len: v.len });
      // a pasted link: straight on, if it can play here
      if (wanted) {
        const hit = items.find((v) => v.id === wanted);
        wanted = null;
        results.replaceChildren();
        if (hit) {
          q.value = "";
          return add(yt(hit));
        }
        return void (note.textContent = error ?? "that video can't play here (or couldn't be found).");
      }
      note.textContent = error ?? (items.length ? "" : "nothing found that can play here.");
      results.replaceChildren(
        ...items.map((v) => {
          const li = el("li");
          const b = button("mixPick", "", () => add(yt(v)));
          b.append(el("span", "mixPickTitle", v.title), el("span", "mixPickBy", [v.channel, v.len ? `${Math.floor(v.len / 60)}:${String(v.len % 60).padStart(2, "0")}` : ""].filter(Boolean).join(" · ")));
          b.setAttribute("aria-label", `add ${v.title}`);
          li.append(b);
          return li;
        }),
      );
    };
    musicHub.found.add(found);
    // the editor goes when the window's body is cleared; stop listening then
    const stop = new MutationObserver(() => {
      if (!find.isConnected) {
        musicHub.found.delete(found);
        stop.disconnect();
      }
    });
    stop.observe(body, { childList: true, subtree: true });
    find.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = q.value.trim();
      if (!text) return;
      wanted = youtubeId(text);
      // the server answers a search in lower case, a link with its id as is
      asked = wanted ?? text.replace(/\s+/g, " ").slice(0, 80).trim().toLowerCase();
      if (!(wanted ? musicHub.look(wanted) : musicHub.find(asked))) return void (note.textContent = "youtube search needs the café to be open.");
      note.textContent = "searching…";
    });
    const save = button("appBtn", "save", () => {
      const c = clean(m)!;
      const it = mixes.put(c, m.id);
      if (!it) return void (note.textContent = "that's too big to keep.");
      editing = null;
      note.textContent = "saved.";
      paint();
    });
    const wrap = el("div", "mixEdit");
    wrap.append(name, preview, cover, el("h3", "regHead", "tracks"), list, pick, find, results, el("p", "appAside", "café tapes, songs the café played lately, or anything on youtube. nothing is downloaded: a mixtape is a list."), save, button("appBtn appQuiet", "cancel", () => ((editing = null), paint())));
    return wrap;
  }

  function view(m: Mixtape & { id: string }) {
    const wrap = el("div", "mixEdit");
    const pals = friends.list.filter((f) => f.state === "friend");
    const to = el("select", "appField");
    to.setAttribute("aria-label", "send to");
    for (const f of pals) to.append(Object.assign(el("option", "", f.name), { value: f.publicId }));
    const msg = el("input", "appField");
    msg.maxLength = 280;
    msg.placeholder = "a note to go with it (optional)";
    msg.setAttribute("aria-label", "note with the mixtape");
    const gift = el("div", "appTools");
    if (pals.length) gift.append(to, msg, button("appBtn", "send it", () => social.mail({ a: "send", kind: "tape", to: to.value, body: msg.value, tape: { name: m.name, tracks: m.tracks, cover: m.cover } })));
    else gift.append(el("span", "appAside", friends.signedIn() ? "add a friend in regulars to send mixtapes." : "sign in to send mixtapes to friends."));
    wrap.append(
      cassette(m),
      el("h3", "", m.name),
      Object.assign(el("ol", "mixTracks"), {}),
      el("div", "appTools"),
      gift,
    );
    (wrap.children[2] as HTMLElement).append(...m.tracks.map((t) => el("li", "", t.title)));
    (wrap.children[3] as HTMLElement).append(
      button("appBtn", "put it on in the café", () => {
        playMix(m);
        note.textContent = "queued (the café's queue takes a few songs from each person at a time).";
      }),
      button("appBtn", "edit", () => ((editing = structuredClone({ name: m.name, tracks: m.tracks, cover: m.cover, id: m.id })), paint())),
      button("appBtn appQuiet", "delete", () => confirm(`delete “${m.name}”?`) && (mixes.remove(m.id), (open = null), paint())),
    );
    return wrap;
  }

  let open: string | null = null;
  function paint() {
    const all = mixes.all().sort((a, b) => b.at - a.at);
    side.replaceChildren(
      button("appBtn", "new mixtape", () => ((editing = fresh()), paint())),
      ...all.map((m) => {
        const b = button("mailItem", "", () => ((open = m.id), (editing = null), paint()));
        b.setAttribute("aria-pressed", String(open === m.id));
        b.append(el("strong", "", m.name), el("span", "", `${m.tracks.length} track${m.tracks.length === 1 ? "" : "s"}`));
        return b;
      }),
    );
    if (editing) return main.replaceChildren(editor(editing));
    const m = all.find((x) => x.id === open);
    main.replaceChildren(m ? view(m) : el("p", "appAside", all.length ? "pick a mixtape." : "no mixtapes yet: make one."));
  }
  mixes.onChange(paint);
  social.on(() => (note.textContent = social.state.said));
  paint();
  return { take: (id: string) => ((open = id), (editing = null), paint()) };
}
