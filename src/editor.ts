import { DEFAULT_LOOK, FACES, GLASSES, HAIR_STYLES, HATS, OUTFITS, SPECIALS, type Appearance, type SpecialId } from "./cafe/character";
import { drawThumbs, type Framing } from "./cafe/thumbs";
import { PRICES, RATE, type Aura } from "./cafe/aura";
import { ACCENTS, BAG, CLOTHES, HAIRS, SKINS, saveLook, shuffleLook } from "./cafe/wardrobe";
import { cleanName, randomName } from "./names";

// the look panel: a category at a time, each option a little portrait of you
// wearing it, the colours that go with it underneath. every change rebuilds you
// straight away and is kept for next time.

type Colours = { label: string; key: keyof Appearance; options: readonly string[] };
type Category = {
  id: string;
  framing: Framing;
  // a word option (look[key] = value), or extras that switch on and off
  key?: keyof Appearance;
  options?: readonly string[];
  colours: Colours[];
};
type Flag = "headphones" | "scarf" | "bag" | "earrings" | "freckles";
const FLAGS: Flag[] = ["headphones", "scarf", "bag", "earrings", "freckles"];

const CATEGORIES: Category[] = [
  { id: "hair", framing: "head", key: "hairStyle", options: HAIR_STYLES, colours: [{ label: "colour", key: "hair", options: HAIRS }] },
  { id: "face", framing: "head", key: "face", options: FACES, colours: [{ label: "skin", key: "skin", options: SKINS }] },
  {
    id: "wear",
    framing: "body",
    key: "outfit",
    options: OUTFITS,
    colours: [
      { label: "colour", key: "coat", options: CLOTHES },
      { label: "accent", key: "accent", options: ACCENTS },
    ],
  },
  { id: "hat", framing: "head", key: "hat", options: HATS, colours: [{ label: "accent", key: "accent", options: ACCENTS }] },
  { id: "glasses", framing: "head", key: "glasses", options: GLASSES, colours: [] },
  { id: "extras", framing: "body", colours: [{ label: "accent", key: "accent", options: ACCENTS }] },
];

export type NameField = { get: () => string; set: (name: string) => void };

export function createEditor(panel: HTMLElement, initial: Appearance, aura: Aura, name: NameField, onChange: (look: Appearance) => void, onClose: () => void, accountPane: HTMLElement) {
  // only wear specials you actually own
  let look: Appearance = { ...initial, specials: (initial.specials ?? []).filter((id) => aura.owned.has(id)) };

  const head = document.createElement("div");
  head.className = "wardrobeHead";
  head.innerHTML =
    `<span class="wTabs"><button type="button" data-tab="look">your look</button><button type="button" data-tab="special">special</button><button type="button" data-tab="account">account</button></span>` +
    `<span><button type="button" data-act="shuffle">shuffle</button><button type="button" data-act="done">done</button></span>`;
  panel.append(head);
  const lookPane = document.createElement("div");
  const specialPane = document.createElement("div");
  specialPane.className = "wSpecial";
  panel.append(lookPane, specialPane, accountPane);

  const paints: (() => void)[] = [];

  // your name, as others see it. kept when you click away or press enter;
  // "another" picks a fresh random one
  const nameRow = document.createElement("div");
  nameRow.className = "wRow wName";
  nameRow.innerHTML = `<span class="wLabel">name</span><span class="wNameField"><input type="text" maxlength="20" spellcheck="false" aria-label="your name" /><button type="button">another</button></span>`;
  const nameInput = nameRow.querySelector("input")!;
  const keepName = (n: string) => {
    const clean = cleanName(n);
    if (clean && clean !== name.get()) name.set(clean);
    nameInput.value = name.get();
  };
  nameInput.addEventListener("change", () => keepName(nameInput.value));
  nameInput.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") nameInput.blur();
    if (e.key === "Escape") {
      nameInput.value = name.get();
      nameInput.blur();
    }
  });
  nameRow.querySelector("button")!.addEventListener("click", () => keepName(randomName()));
  lookPane.append(nameRow);
  paints.push(() => {
    if (document.activeElement !== nameInput) nameInput.value = name.get();
  });

  // category tabs, then a grid of portraits, then the matching colour rows
  const cats = document.createElement("div");
  cats.className = "wCats";
  const grid = document.createElement("div");
  grid.className = "wGrid";
  const colourBox = document.createElement("div");
  lookPane.append(cats, grid, colourBox);
  let current = CATEGORIES[0];
  // what the tiles were last drawn from, so a repaint only redraws on a real change
  let drawn = "";

  const value = (key: keyof Appearance) => look[key] ?? DEFAULT_LOOK[key];
  const isOn = (f: Flag) => !!look[f];
  const flip = (f: Flag) => {
    if (f === "bag") look.bag = look.bag ? undefined : BAG;
    else look[f] = !look[f];
  };

  for (const cat of CATEGORIES) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = cat.id;
    b.addEventListener("click", () => show(cat));
    cats.append(b);
    paints.push(() => b.setAttribute("aria-pressed", String(cat === current)));
  }

  function show(cat: Category) {
    current = cat;
    drawn = "";
    grid.replaceChildren();
    colourBox.replaceChildren();
    // previews leave specials off, so every tile shows its own option
    const tiles: { canvas: HTMLCanvasElement; preview: () => Appearance }[] = [];
    const tile = (label: string, on: () => boolean, pick: () => void, preview: () => Appearance) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "wTile";
      const canvas = document.createElement("canvas");
      const name = document.createElement("span");
      name.textContent = label;
      b.append(canvas, name);
      b.addEventListener("click", () => {
        pick();
        commit();
      });
      grid.append(b);
      tiles.push({ canvas, preview });
      paintTiles.push(() => b.setAttribute("aria-pressed", String(on())));
    };
    paintTiles.length = 0;
    if (cat.key && cat.options) {
      const key = cat.key;
      for (const v of cat.options)
        tile(v, () => value(key) === v, () => ((look as Record<string, unknown>)[key] = v), () => ({ ...look, specials: [], [key]: v }));
    } else {
      for (const f of FLAGS)
        tile(f, () => isOn(f), () => flip(f), () => ({ ...look, specials: [], ...(f === "bag" ? { bag: BAG } : { [f]: true }) }));
    }
    for (const row of cat.colours) {
      const el = document.createElement("div");
      el.className = "wRow";
      const label = document.createElement("span");
      label.className = "wLabel";
      label.textContent = row.label;
      const opts = document.createElement("div");
      opts.className = "wSwatches";
      for (const v of row.options) {
        const b = document.createElement("button");
        b.type = "button";
        b.style.background = v;
        b.setAttribute("aria-label", `${row.label} ${v}`);
        b.addEventListener("click", () => {
          (look as Record<string, unknown>)[row.key] = v;
          commit();
        });
        opts.append(b);
        paintTiles.push(() => b.setAttribute("aria-pressed", String(look[row.key] === v)));
      }
      el.append(label, opts);
      colourBox.append(el);
    }
    redraw = () => {
      const key = JSON.stringify({ ...look, specials: [] });
      if (key === drawn || panel.dataset.open !== "true") return;
      drawn = key;
      drawThumbs(tiles.map((t) => [t.canvas, t.preview(), cat.framing]));
    };
    paint();
  }
  const paintTiles: (() => void)[] = [];
  let redraw = () => {};
  paints.push(() => {
    paintTiles.forEach((p) => p());
    redraw();
  });
  queueMicrotask(() => show(current));

  // ── special: pieces bought with aura ──
  const balance = document.createElement("p");
  balance.className = "wBalance";
  specialPane.append(balance);
  const worn = (id: SpecialId) => !!look.specials?.includes(id);
  const wear = (id: SpecialId, on: boolean) => {
    // one special per slot; a piece that spans two slots clears both
    const slots: readonly string[] = SPECIALS[id].slots;
    const rest = (look.specials ?? []).filter((x) => x !== id && !SPECIALS[x].slots.some((sl) => slots.includes(sl)));
    look.specials = on ? [...rest, id] : rest;
  };
  for (const id of Object.keys(SPECIALS) as SpecialId[]) {
    const el = document.createElement("div");
    el.className = "wItem";
    const name = document.createElement("span");
    name.textContent = SPECIALS[id].name;
    const price = document.createElement("span");
    price.className = "wPrice";
    const act = document.createElement("button");
    act.type = "button";
    act.addEventListener("click", () => {
      if (!aura.owned.has(id)) {
        act.disabled = true;
        aura.buy(id, (ok) => {
          if (ok) wear(id, true);
          commit();
        });
        return;
      }
      wear(id, !worn(id));
      commit();
    });
    el.append(name, price, act);
    specialPane.append(el);
    paints.push(() => {
      const owned = aura.owned.has(id);
      const afford = aura.balance >= PRICES[id];
      price.textContent = owned ? "yours" : `${PRICES[id]} aura`;
      act.textContent = !owned ? "buy" : worn(id) ? "take off" : "wear";
      act.disabled = !owned && !afford;
      act.setAttribute("aria-pressed", String(worn(id)));
      el.dataset.state = owned ? (worn(id) ? "worn" : "owned") : afford ? "afford" : "short";
    });
  }
  paints.push(() => {
    balance.innerHTML = `<b>${Math.floor(aura.balance)}</b> aura <span>· earned while you sit, ${RATE} a minute${aura.server ? ", kept on the café's server" : ", kept in this browser"}</span>`;
  });
  aura.onChange(() => paint());

  type Tab = "look" | "special" | "account";
  const tab = (t: Tab) => {
    lookPane.hidden = t !== "look";
    specialPane.hidden = t !== "special";
    accountPane.hidden = t !== "account";
    (head.querySelector('[data-act="shuffle"]') as HTMLElement).hidden = t !== "look";
    for (const b of head.querySelectorAll<HTMLElement>("[data-tab]")) b.setAttribute("aria-pressed", String(b.dataset.tab === t));
  };
  for (const b of head.querySelectorAll<HTMLElement>("[data-tab]")) b.addEventListener("click", () => tab(b.dataset.tab as Tab));
  tab("look");

  const paint = () => paints.forEach((p) => p());
  const commit = () => {
    saveLook(look);
    onChange({ ...look });
    paint();
  };
  head.querySelector('[data-act="shuffle"]')!.addEventListener("click", () => {
    // a new everyday look; specials you're wearing stay on
    look = { ...shuffleLook(), specials: look.specials };
    commit();
  });
  head.querySelector('[data-act="done"]')!.addEventListener("click", onClose);
  paint();

  return {
    open: (on: boolean) => {
      panel.dataset.open = String(on);
      if (on) paint();
    },
    // the server says you look like this now (signing in on a new browser)
    setLook(next: Appearance) {
      look = { ...next };
      saveLook(look);
      paint();
    },
    // what you own changed: take off anything you no longer have
    owned() {
      const keep = (look.specials ?? []).filter((id) => aura.owned.has(id));
      if (keep.length !== (look.specials ?? []).length) {
        look.specials = keep;
        commit();
      } else paint();
    },
    get look() {
      return { ...look };
    },
  };
}
