import { FACES, GLASSES, HAIR_STYLES, HATS, OUTFITS, SPECIALS, type Appearance, type SpecialId } from "./cafe/character";
import { PRICES, RATE, type Aura } from "./cafe/aura";
import { ACCENTS, BAG, CLOTHES, HAIRS, SKINS, saveLook, shuffleLook } from "./cafe/wardrobe";
import { cleanName, randomName } from "./names";

// the look panel: plain lowercase rows of words and swatches. every change
// rebuilds you straight away and is kept for next time.

type Row =
  | { kind: "words"; label: string; key: keyof Appearance; options: readonly string[] }
  | { kind: "swatches"; label: string; key: keyof Appearance; options: readonly string[] }
  | { kind: "toggles"; label: string };

const ROWS: Row[] = [
  { kind: "words", label: "hair", key: "hairStyle", options: HAIR_STYLES },
  { kind: "swatches", label: "", key: "hair", options: HAIRS },
  { kind: "words", label: "face", key: "face", options: FACES },
  { kind: "swatches", label: "skin", key: "skin", options: SKINS },
  { kind: "words", label: "wear", key: "outfit", options: OUTFITS },
  { kind: "swatches", label: "", key: "coat", options: CLOTHES },
  { kind: "swatches", label: "accent", key: "accent", options: ACCENTS },
  { kind: "words", label: "glasses", key: "glasses", options: GLASSES },
  { kind: "words", label: "hat", key: "hat", options: HATS },
  { kind: "toggles", label: "extras" },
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

  for (const row of ROWS) {
    const el = document.createElement("div");
    el.className = "wRow";
    const label = document.createElement("span");
    label.className = "wLabel";
    label.textContent = row.label;
    const opts = document.createElement("div");
    opts.className = row.kind === "swatches" ? "wSwatches" : "wWords";
    el.append(label, opts);
    lookPane.append(el);

    if (row.kind === "toggles") {
      const toggles: { name: string; on: () => boolean; flip: () => void }[] = [
        { name: "headphones", on: () => !!look.headphones, flip: () => (look.headphones = !look.headphones) },
        { name: "scarf", on: () => !!look.scarf, flip: () => (look.scarf = !look.scarf) },
        { name: "bag", on: () => !!look.bag, flip: () => (look.bag = look.bag ? undefined : BAG) },
      ];
      for (const t of toggles) {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = t.name;
        b.addEventListener("click", () => {
          t.flip();
          commit();
        });
        opts.append(b);
        paints.push(() => b.setAttribute("aria-pressed", String(t.on())));
      }
      continue;
    }
    for (const value of row.options) {
      const b = document.createElement("button");
      b.type = "button";
      if (row.kind === "swatches") {
        b.style.background = value;
        b.setAttribute("aria-label", `${row.label || row.key} ${value}`);
      } else b.textContent = value;
      b.addEventListener("click", () => {
        (look as Record<string, unknown>)[row.key] = value;
        commit();
      });
      opts.append(b);
      paints.push(() => b.setAttribute("aria-pressed", String(look[row.key] === value)));
    }
  }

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
    open: (on: boolean) => (panel.dataset.open = String(on)),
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
