// minesweeper's rules. the mines are laid after the first click, away from
// it, so the first click is never a mine. plain functions with no imports.

export type Size = { w: number; h: number; mines: number };
export const SIZES: Record<"small" | "medium" | "large", Size> = {
  small: { w: 9, h: 9, mines: 10 },
  medium: { w: 16, h: 16, mines: 40 },
  large: { w: 30, h: 16, mines: 99 },
};

export type Cell = { mine: boolean; open: boolean; flag: boolean; near: number };
export type Board = { size: Size; cells: Cell[]; laid: boolean; state: "playing" | "won" | "lost"; started: number; ended: number };

export const newBoard = (size: Size): Board => ({
  size,
  cells: Array.from({ length: size.w * size.h }, () => ({ mine: false, open: false, flag: false, near: 0 })),
  laid: false,
  state: "playing",
  started: 0,
  ended: 0,
});

export function neighbours(size: Size, i: number): number[] {
  const x = i % size.w;
  const y = Math.floor(i / size.w);
  const out: number[] = [];
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < size.w && ny < size.h) out.push(ny * size.w + nx);
    }
  return out;
}

// lay the mines, keeping the first click and its neighbours clear
export function lay(b: Board, first: number, rand: () => number = Math.random) {
  const keep = new Set([first, ...neighbours(b.size, first)]);
  const spots = b.cells.map((_, i) => i).filter((i) => !keep.has(i));
  for (let n = 0; n < b.size.mines && spots.length; n++) {
    const k = Math.floor(rand() * spots.length);
    b.cells[spots[k]].mine = true;
    spots.splice(k, 1);
  }
  b.cells.forEach((c, i) => (c.near = neighbours(b.size, i).filter((j) => b.cells[j].mine).length));
  b.laid = true;
}

export function open(b: Board, i: number, now = Date.now(), rand?: () => number) {
  if (b.state !== "playing") return;
  const c = b.cells[i];
  if (!c || c.open || c.flag) return;
  if (!b.laid) {
    lay(b, i, rand);
    b.started = now;
  }
  if (c.mine) {
    c.open = true;
    b.state = "lost";
    b.ended = now;
    for (const m of b.cells) if (m.mine) m.open = true;
    return;
  }
  // open the empty area around a zero
  const todo = [i];
  while (todo.length) {
    const j = todo.pop()!;
    const d = b.cells[j];
    if (d.open || d.flag) continue;
    d.open = true;
    if (d.near === 0) todo.push(...neighbours(b.size, j));
  }
  if (b.cells.every((x) => x.mine || x.open)) {
    b.state = "won";
    b.ended = now;
  }
}

// an opened number with as many flags round it as it says: open the rest
export function chord(b: Board, i: number, now = Date.now()) {
  const c = b.cells[i];
  if (b.state !== "playing" || !c?.open || !c.near) return;
  const around = neighbours(b.size, i);
  if (around.filter((j) => b.cells[j].flag).length !== c.near) return;
  for (const j of around) open(b, j, now);
}

export function flag(b: Board, i: number) {
  const c = b.cells[i];
  if (b.state !== "playing" || !c || c.open) return;
  c.flag = !c.flag;
}

export const flagsLeft = (b: Board) => b.size.mines - b.cells.filter((c) => c.flag).length;
