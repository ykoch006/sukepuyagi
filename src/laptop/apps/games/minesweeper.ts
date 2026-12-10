// minesweeper: click to open, right-click (or flag mode) to flag, click an
// opened number with its flags placed to open round it. arrow keys move,
// space or enter opens, f flags. your best times stay with your things.

import { chord, flag, flagsLeft, newBoard, open, SIZES, type Board } from "./mines";
import { button, el, type AppCtx } from "../ui";

type SizeName = keyof typeof SIZES;
type Best = Partial<Record<SizeName, number>>;

export function mountMinesweeper(body: HTMLElement, { vault }: AppCtx) {
  const best = vault.collection<Best>("pref", (r) => (r && typeof r === "object" ? Object.fromEntries(Object.entries(r).filter(([k, v]) => k in SIZES && typeof v === "number" && v > 0)) : null));
  body.classList.add("minesApp");
  let size: SizeName = "small";
  let b: Board = newBoard(SIZES[size]);
  let flagging = false;
  let focusAt = 0;

  const top = el("div", "minesTop");
  const left = el("span", "minesCount");
  const face = button("appBtn minesFace", "new", () => reset());
  const clock = el("span", "minesCount");
  top.append(left, face, clock);
  const sizes = el("div", "appTabs");
  for (const s of Object.keys(SIZES) as SizeName[]) {
    const x = button("appBtn", s, () => {
      size = s;
      reset();
    });
    x.dataset.size = s;
    sizes.append(x);
  }
  const flagBtn = button("appBtn", "flag mode: off", () => {
    flagging = !flagging;
    flagBtn.textContent = `flag mode: ${flagging ? "on" : "off"}`;
    flagBtn.setAttribute("aria-pressed", String(flagging));
  });
  sizes.append(flagBtn);
  const grid = el("div", "minesGrid");
  grid.setAttribute("role", "grid");
  const note = el("p", "appAside");
  body.append(sizes, top, grid, note);

  const cells: HTMLButtonElement[] = [];
  function reset() {
    b = newBoard(SIZES[size]);
    focusAt = 0;
    build();
    paint();
  }
  function build() {
    grid.style.gridTemplateColumns = `repeat(${b.size.w}, var(--cell))`;
    cells.length = 0;
    grid.replaceChildren(
      ...b.cells.map((_, i) => {
        const c = el("button", "mineCell") as HTMLButtonElement;
        c.type = "button";
        c.tabIndex = i === focusAt ? 0 : -1;
        c.addEventListener("click", () => act(i, flagging ? "flag" : "open"));
        c.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          act(i, "flag");
        });
        c.addEventListener("keydown", (e) => key(e, i));
        cells.push(c);
        return c;
      }),
    );
    for (const x of sizes.querySelectorAll<HTMLElement>("[data-size]")) x.setAttribute("aria-pressed", String(x.dataset.size === size));
  }
  function act(i: number, what: "open" | "flag") {
    const c = b.cells[i];
    if (what === "flag") flag(b, i);
    else if (c.open) chord(b, i);
    else open(b, i);
    if (b.state === "won") {
      const t = Math.round((b.ended - b.started) / 1000);
      const was = best.get("mines-best")?.[size];
      if (!was || t < was) best.put({ ...(best.get("mines-best") ?? {}), [size]: t }, "mines-best");
    }
    paint();
  }
  function key(e: KeyboardEvent, i: number) {
    const w = b.size.w;
    const go = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -w, ArrowDown: w }[e.key];
    if (go !== undefined) {
      const j = i + go;
      if (j >= 0 && j < b.cells.length && !(go === -1 && i % w === 0) && !(go === 1 && j % w === 0)) {
        cells[i].tabIndex = -1;
        cells[j].tabIndex = 0;
        cells[j].focus();
        focusAt = j;
      }
    } else if (e.key === " " || e.key === "Enter") act(i, "open");
    else if (e.key === "f") act(i, "flag");
    else return;
    e.preventDefault();
  }
  function paint() {
    b.cells.forEach((c, i) => {
      const x = cells[i];
      x.dataset.open = String(c.open);
      x.dataset.n = c.open && !c.mine ? String(c.near) : "";
      x.textContent = c.flag && !c.open ? "⚑" : c.open ? (c.mine ? "✱" : c.near ? String(c.near) : "") : "";
      x.dataset.mine = String(c.open && c.mine);
      x.setAttribute("aria-label", c.flag && !c.open ? "flagged" : !c.open ? "hidden" : c.mine ? "mine" : c.near ? `${c.near} near` : "empty");
    });
    left.textContent = String(flagsLeft(b)).padStart(3, "0");
    face.textContent = b.state === "won" ? "won! again" : b.state === "lost" ? "boom. again" : "new";
    const mine = best.get("mines-best")?.[size];
    note.textContent = b.state === "won" ? `cleared in ${Math.round((b.ended - b.started) / 1000)} s${mine ? `. your best here: ${mine} s` : ""}` : mine ? `your best on ${size}: ${mine} s` : "right-click (or flag mode) to flag a mine";
  }
  window.setInterval(() => {
    if (!body.isConnected) return;
    const t = b.started ? Math.min(999, Math.floor(((b.ended || Date.now()) - b.started) / 1000)) : 0;
    clock.textContent = String(t).padStart(3, "0");
  }, 250);
  reset();
}
