// klondike solitaire's rules: plain functions with no imports.
// a card is a number 0-51: suit = floor(n / 13) (0 spades, 1 hearts,
// 2 diamonds, 3 clubs), rank = n % 13 + 1 (1 ace … 13 king).

export type Pile = { cards: number[]; up: number }; // up: how many at the top are face up
export type Deal = { stock: number[]; waste: number[]; found: number[][]; tab: Pile[]; draw: 1 | 3; moves: number };
// where a card is taken from or put: the waste, a foundation (0-3), a tableau column (0-6)
export type Spot = { at: "waste" } | { at: "found"; i: number } | { at: "tab"; i: number; n?: number };

export const suit = (c: number) => Math.floor(c / 13);
export const rank = (c: number) => (c % 13) + 1;
export const red = (c: number) => suit(c) === 1 || suit(c) === 2;

export function deal(draw: 1 | 3 = 1, rand: () => number = Math.random): Deal {
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const tab: Pile[] = [];
  for (let i = 0; i < 7; i++) tab.push({ cards: deck.splice(0, i + 1), up: 1 });
  return { stock: deck, waste: [], found: [[], [], [], []], tab, draw, moves: 0 };
}

const copy = (d: Deal): Deal => ({ ...d, stock: [...d.stock], waste: [...d.waste], found: d.found.map((f) => [...f]), tab: d.tab.map((p) => ({ cards: [...p.cards], up: p.up })) });

// turn over from the stock (or turn the waste back over when it's empty)
export function flip(d: Deal): Deal {
  const n = copy(d);
  if (!n.stock.length) {
    if (!n.waste.length) return d;
    n.stock = n.waste.reverse();
    n.waste = [];
  } else for (let i = 0; i < n.draw && n.stock.length; i++) n.waste.push(n.stock.pop()!);
  n.moves++;
  return n;
}

// the cards a move would lift: the top of the waste or a foundation, or a
// face-up run from a column (n cards from the top)
function lift(d: Deal, from: Spot): number[] | null {
  if (from.at === "waste") return d.waste.length ? [d.waste[d.waste.length - 1]] : null;
  if (from.at === "found") {
    const f = d.found[from.i];
    return f?.length ? [f[f.length - 1]] : null;
  }
  const p = d.tab[from.i];
  const n = from.n ?? 1;
  if (!p || n < 1 || n > p.up || n > p.cards.length) return null;
  return p.cards.slice(-n);
}

export function canPut(d: Deal, cards: number[], to: Spot): boolean {
  const c = cards[0];
  if (to.at === "found") {
    const f = d.found[to.i];
    if (!f || cards.length !== 1) return false;
    return f.length ? suit(f[f.length - 1]) === suit(c) && rank(c) === rank(f[f.length - 1]) + 1 : rank(c) === 1;
  }
  if (to.at === "tab") {
    const p = d.tab[to.i];
    if (!p) return false;
    if (!p.cards.length) return rank(c) === 13;
    const top = p.cards[p.cards.length - 1];
    return red(top) !== red(c) && rank(top) === rank(c) + 1;
  }
  return false;
}

export function move(d: Deal, from: Spot, to: Spot): Deal | null {
  if (from.at === to.at && (from as any).i === (to as any).i) return null;
  const cards = lift(d, from);
  if (!cards || !canPut(d, cards, to)) return null;
  const n = copy(d);
  if (from.at === "waste") n.waste.pop();
  else if (from.at === "found") n.found[from.i].pop();
  else {
    const p = n.tab[from.i];
    p.cards.splice(-cards.length);
    p.up -= cards.length;
    // the card underneath turns face up
    if (p.cards.length && p.up <= 0) p.up = 1;
    if (!p.cards.length) p.up = 0;
  }
  if (to.at === "found") n.found[to.i].push(cards[0]);
  else if (to.at === "tab") {
    n.tab[to.i].cards.push(...cards);
    n.tab[to.i].up += cards.length;
  }
  n.moves++;
  return n;
}

// a double-click: the card goes to whichever foundation takes it
export function toFoundation(d: Deal, from: Spot): Deal | null {
  for (let i = 0; i < 4; i++) {
    const n = move(d, from, { at: "found", i });
    if (n) return n;
  }
  return null;
}

export const won = (d: Deal) => d.found.every((f) => f.length === 13);

// everything's face up and the stock's empty: it can finish itself
export const solvable = (d: Deal) => !d.stock.length && !d.waste.length && d.tab.every((p) => p.up === p.cards.length);
export function finish(d: Deal): Deal {
  let n = d;
  for (let guard = 0; guard < 200 && !won(n); guard++) {
    let moved = false;
    for (let i = 0; i < 7 && !moved; i++) {
      const m = toFoundation(n, { at: "tab", i });
      if (m) {
        n = m;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return n;
}
