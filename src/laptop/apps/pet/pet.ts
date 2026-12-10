// the desk pet's window. pick one and name it; feed it, play, let it nap or
// give it a pat. it never dies or stays sad (petdata.ts), and it earns
// nothing: it's just company. it lives with your other things.

import { act, age, cleanPet, hatch, KINDS, mood, type Act, type Kind, type Pet } from "./petdata";
import { button, el, statusLine, type AppCtx } from "../ui";

const ID = "pet";
// little pictures, by kind and mood, from plain characters
const FACE: Record<Kind, Record<ReturnType<typeof mood>, string>> = {
  cat: { happy: "=^ ◡ ^=", content: "=^ . ^=", peckish: "=^ o ^=", bored: "=^ - ^=", sleepy: "=- . -=" },
  blob: { happy: "( ◕ ◡ ◕ )", content: "( • ‿ • )", peckish: "( ° o ° )", bored: "( ¬ _ ¬ )", sleepy: "( - . - )" },
  bird: { happy: "<( ◕ v ◕ )", content: "<( • v • )", peckish: "<( ° o ° )", bored: "<( ¬ v ¬ )", sleepy: "<( - v - )" },
};
const SAY: Record<ReturnType<typeof mood>, string> = {
  happy: "is having a lovely time.",
  content: "is doing fine.",
  peckish: "could do with a snack.",
  bored: "would like to play.",
  sleepy: "is a bit sleepy.",
};
const DID: Record<Act, string> = { feed: "munches happily.", play: "chases the string about.", nap: "curls up for a nap.", pat: "leans into it." };

export function mountPet(body: HTMLElement, { vault }: AppCtx) {
  const store = vault.collection<Pet>("pref", cleanPet);
  body.classList.add("petApp");
  const stage = el("div", "petStage");
  const face = el("div", "petFace");
  face.setAttribute("aria-hidden", "true");
  const line = el("p", "petLine");
  line.setAttribute("aria-live", "polite");
  const bars = el("div", "petBars");
  const acts = el("div", "appTools petActs");
  stage.append(face, line);
  body.append(stage, bars, acts, statusLine(vault));
  let last = "";

  const bar = (label: string, v: number) => {
    const b = el("div", "petBar");
    const m = el("meter");
    m.min = 0;
    m.max = 100;
    m.value = v;
    m.setAttribute("aria-label", label);
    b.append(el("span", "", label), m);
    return b;
  };

  function adopt() {
    let kind: Kind = "cat";
    const name = el("input", "appField");
    name.placeholder = "a name";
    name.maxLength = 20;
    name.setAttribute("aria-label", "name");
    const pick = el("div", "appTabs");
    const paintPick = () => pick.querySelectorAll<HTMLElement>("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.kind === kind)));
    for (const k of KINDS) {
      const b = button("appBtn", `${FACE[k].happy}  ${k}`, () => {
        kind = k;
        paintPick();
      });
      b.dataset.kind = k;
      pick.append(b);
    }
    paintPick();
    face.textContent = "";
    line.textContent = "who'd you like to keep you company?";
    bars.replaceChildren(pick, name);
    acts.replaceChildren(
      button("appBtn", "say hello", () => {
        store.put(hatch(name.value, kind), ID);
        last = "";
        paint();
      }),
    );
  }

  function paint() {
    const raw = store.get(ID);
    if (!raw) return adopt();
    // the clock moves on whenever you look
    const p = age(raw);
    const m = mood(p);
    face.textContent = FACE[p.kind][m];
    face.dataset.mood = m;
    line.textContent = last || `${p.name} ${SAY[m]}`;
    bars.replaceChildren(bar("fed", p.fed), bar("played", p.play), bar("rested", p.rest));
    acts.replaceChildren(
      ...(["feed", "play", "nap", "pat"] as Act[]).map((a) =>
        button("appBtn", a, () => {
          const next = act(store.get(ID) ?? p, a);
          store.put(next, ID);
          last = `${next.name} ${DID[a]}`;
          paint();
        }),
      ),
      button("appBtn appQuiet", "rename", () => {
        const n = prompt("a new name", p.name);
        if (n !== null) store.put({ ...p, name: n }, ID);
        last = "";
        paint();
      }),
    );
  }
  store.onChange(paint);
  // a slow look-in, so the bars drift while it's open
  window.setInterval(() => body.isConnected && !body.closest("[hidden]") && paint(), 60_000);
  paint();
}
