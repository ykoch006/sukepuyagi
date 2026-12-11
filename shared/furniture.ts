// furniture for any place with a floor grid (the apartment now). one catalogue
// for the server and the browser: a layout is checked the same way on both,
// and the server's check is the one that counts.

import CATALOGUE from "./furniture.json" with { type: "json" };

export type Piece = { id: string; name: string; w: number; d: number; flat?: boolean; item?: string };
// a placed piece: its catalogue id, the cell of its corner nearest the room's
// corner, and quarter turns
export type Placed = { p: string; x: number; z: number; r: number };
// the room itself: walls, floor and light, picked from the lists below
export type Layout = { items: Placed[]; wall: string; floor: string; light: string };

export const ROOM = CATALOGUE.room as { w: number; d: number };
export const CAP = CATALOGUE.cap as number;
export const EACH = CATALOGUE.each as number;
export const PIECES = CATALOGUE.pieces as Piece[];
export const PIECE = new Map(PIECES.map((p) => [p.id, p]));
export const WALLS = CATALOGUE.walls as string[];
export const FLOORS = CATALOGUE.floors as string[];
export const LIGHTS = CATALOGUE.lights as string[];
const pick = (list: string[], v: unknown) => (typeof v === "string" && list.includes(v) ? v : list[0]);

// the cells a piece covers once turned
export const size = (piece: Piece, r: number) => (r % 2 ? { w: piece.d, d: piece.w } : { w: piece.w, d: piece.d });

// can this account use the piece: free ones always, the rest once bought
export const usable = (piece: Piece, owned: (item: string) => boolean) => !piece.item || owned(piece.item);

// keeps what's real, owned, inside the room and not overlapping (rugs only
// overlap other rugs' cells); anything else is dropped, earlier pieces first
export function cleanLayout(raw: unknown, owned: (item: string) => boolean): Layout {
  const r0 = (raw && typeof raw === "object" ? raw : {}) as Partial<Layout>;
  const list = Array.isArray(r0.items) ? r0.items : [];
  const items: Placed[] = [];
  const taken = [new Set<number>(), new Set<number>()];
  const count = new Map<string, number>();
  for (const it of list.slice(0, CAP * 2)) {
    if (items.length >= CAP || !it || typeof it !== "object") continue;
    const piece = PIECE.get(it.p);
    const { x, z, r } = it;
    if (!piece || !usable(piece, owned) || ![0, 1, 2, 3].includes(r) || !Number.isInteger(x) || !Number.isInteger(z)) continue;
    if ((count.get(piece.id) ?? 0) >= EACH) continue;
    const s = size(piece, r);
    if (x < 0 || z < 0 || x + s.w > ROOM.w || z + s.d > ROOM.d) continue;
    const layer = taken[piece.flat ? 0 : 1];
    const cells: number[] = [];
    for (let i = x; i < x + s.w; i++) for (let j = z; j < z + s.d; j++) cells.push(j * ROOM.w + i);
    if (cells.some((c) => layer.has(c))) continue;
    for (const c of cells) layer.add(c);
    count.set(piece.id, (count.get(piece.id) ?? 0) + 1);
    items.push({ p: piece.id, x, z, r });
  }
  return { items, wall: pick(WALLS, r0.wall), floor: pick(FLOORS, r0.floor), light: pick(LIGHTS, r0.light) };
}

// a first room, so it never starts bare
export const STARTER: Layout = {
  wall: WALLS[0],
  floor: FLOORS[0],
  light: LIGHTS[0],
  items: [
    { p: "rug", x: 3, z: 2, r: 0 },
    { p: "bed", x: 0, z: 0, r: 0 },
    { p: "desk", x: 5, z: 0, r: 0 },
    { p: "chair", x: 5, z: 1, r: 2 },
    { p: "lamp", x: 7, z: 0, r: 0 },
    { p: "plant", x: 2, z: 0, r: 0 },
    { p: "table", x: 3, z: 3, r: 0 },
  ],
};
