import { FACES, GLASSES, HAIR_STYLES, HATS, OUTFITS, type Appearance } from "./cafe/character";
import { ACCENTS, BAG, CLOTHES, HAIRS, SKINS, saveLook, shuffleLook } from "./cafe/wardrobe";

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

export function createEditor(panel: HTMLElement, initial: Appearance, onChange: (look: Appearance) => void, onClose: () => void) {
  let look: Appearance = { ...initial };

  const head = document.createElement("div");
  head.className = "wardrobeHead";
  head.innerHTML = `<span>your look</span><span><button type="button" data-act="shuffle">shuffle</button><button type="button" data-act="done">done</button></span>`;
  panel.append(head);

  const paints: (() => void)[] = [];
  for (const row of ROWS) {
    const el = document.createElement("div");
    el.className = "wRow";
    const label = document.createElement("span");
    label.className = "wLabel";
    label.textContent = row.label;
    const opts = document.createElement("div");
    opts.className = row.kind === "swatches" ? "wSwatches" : "wWords";
    el.append(label, opts);
    panel.append(el);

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

  const paint = () => paints.forEach((p) => p());
  const commit = () => {
    saveLook(look);
    onChange({ ...look });
    paint();
  };
  head.querySelector('[data-act="shuffle"]')!.addEventListener("click", () => {
    look = shuffleLook();
    commit();
  });
  head.querySelector('[data-act="done"]')!.addEventListener("click", onClose);
  paint();

  return {
    open: (on: boolean) => (panel.dataset.open = String(on)),
  };
}
