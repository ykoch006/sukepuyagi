// solitaire (klondike): click a card to pick it up, click where it goes.
// double-click sends a card to the foundations. undo as far back as you like.

import { deal, finish, flip, move, rank, red, solvable, suit, toFoundation, won, type Deal, type Spot } from "./klondike";
import { button, el, type AppCtx } from "../ui";

const SUITS = ["♠", "♥", "♦", "♣"];
const RANKS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const name = (c: number) => `${RANKS[rank(c)]}${SUITS[suit(c)]}`;

export function mountSolitaire(body: HTMLElement, _ctx: AppCtx) {
  body.classList.add("solApp");
  let draw: 1 | 3 = 1;
  let d: Deal = deal(draw);
  let history: Deal[] = [];
  let held: Spot | null = null;

  const tools = el("div", "appTools");
  const drawBtn = button("appBtn", "draw 1", () => {
    draw = draw === 1 ? 3 : 1;
    drawBtn.textContent = `draw ${draw}`;
    fresh();
  });
  const undo = button("appBtn", "undo", () => {
    const last = history.pop();
    if (last) {
      d = last;
      held = null;
      paint();
    }
  });
  const auto = button("appBtn", "finish", () => commit(finish(d)));
  const status = el("span", "appAside");
  tools.append(button("appBtn", "new game", fresh), drawBtn, undo, auto, status);
  const top = el("div", "solTop");
  const tab = el("div", "solTab");
  body.append(tools, top, tab);

  function fresh() {
    d = deal(draw);
    history = [];
    held = null;
    paint();
  }
  function commit(n: Deal | null) {
    if (!n || n === d) return false;
    history.push(d);
    if (history.length > 500) history.shift();
    d = n;
    held = null;
    paint();
    return true;
  }
  // a click on a spot: pick up, or put down what's held
  function tap(spot: Spot) {
    if (held) {
      const ok = commit(move(d, held, spot));
      if (!ok) {
        held = spot.at === "waste" || spot.at === "found" || (spot.at === "tab" && (spot.n ?? 0) > 0) ? spot : null;
        paint();
      }
      return;
    }
    held = spot;
    paint();
  }
  const card = (c: number | null, faceUp: boolean, label: string, onClick?: () => void, onDouble?: () => void, isHeld = false) => {
    const b = el("button", "card");
    b.type = "button";
    if (c === null) b.dataset.empty = "true";
    else if (!faceUp) b.dataset.back = "true";
    else {
      b.dataset.red = String(red(c));
      b.append(el("span", "cardCorner", name(c)), el("span", "cardSuit", SUITS[suit(c)]));
    }
    b.setAttribute("aria-label", label);
    if (isHeld) b.dataset.held = "true";
    if (onClick) b.addEventListener("click", onClick);
    if (onDouble) b.addEventListener("dblclick", onDouble);
    return b;
  };
  function paint() {
    const top0 = d.waste.length ? d.waste[d.waste.length - 1] : null;
    const isHeld = (s: Spot) => !!held && held.at === s.at && (held as any).i === (s as any).i;
    top.replaceChildren(
      card(d.stock.length ? 0 : null, false, d.stock.length ? `stock, ${d.stock.length} cards` : "turn the waste back over", () => {
        held = null;
        commit(flip(d));
      }),
      card(top0, true, top0 === null ? "waste, empty" : `waste: ${name(top0)}`, () => top0 !== null && tap({ at: "waste" }), () => commit(toFoundation(d, { at: "waste" })), isHeld({ at: "waste" })),
      el("span", "solGap"),
      ...d.found.map((f, i) => {
        const c = f.length ? f[f.length - 1] : null;
        return card(c, true, c === null ? `foundation ${i + 1}, empty` : `foundation: ${name(c)}`, () => (held ? tap({ at: "found", i }) : c !== null && tap({ at: "found", i })), undefined, isHeld({ at: "found", i }));
      }),
    );
    tab.replaceChildren(
      ...d.tab.map((p, i) => {
        const col = el("div", "solCol");
        if (!p.cards.length) col.append(card(null, false, `column ${i + 1}, empty`, () => held && tap({ at: "tab", i })));
        p.cards.forEach((c, k) => {
          const up = k >= p.cards.length - p.up;
          const n = p.cards.length - k;
          const heldHere = !!held && held.at === "tab" && held.i === i && (held.n ?? 1) >= n;
          col.append(card(c, up, up ? name(c) : "face down", up ? () => (held ? tap({ at: "tab", i }) : tap({ at: "tab", i, n })) : undefined, up && n === 1 ? () => commit(toFoundation(d, { at: "tab", i })) : undefined, heldHere));
        });
        return col;
      }),
    );
    undo.disabled = !history.length;
    auto.hidden = !solvable(d) || won(d);
    status.textContent = won(d) ? `done, in ${d.moves} moves.` : `${d.moves} move${d.moves === 1 ? "" : "s"}`;
  }
  paint();
}
