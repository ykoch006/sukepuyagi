// chess and reversi at your table: what the server last said about the game
// there, and a way to send it moves. main.ts connects this to the socket;
// the board windows listen. the server checks every move (server/tablegames.mjs).

export type TablePlayer = { id: number; name: string } | null;
export type TableGame = { kind: "chess" | "reversi" | null; players: TablePlayer[]; game: any; note: string };
type Send = (msg: { a: "join" | "move" | "resign" | "leave" | "look"; kind?: string; from?: number; to?: number; promo?: string; at?: number }) => void;

let current: TableGame = { kind: null, players: [], game: null, note: "" };
let seated = false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());

export const tableGame = {
  send: (() => {}) as Send,
  me: () => 0,
  get state() {
    return current;
  },
  get seated() {
    return seated;
  },
  // from the socket
  receive(s: any) {
    current = {
      kind: s?.kind === "chess" || s?.kind === "reversi" ? s.kind : null,
      players: Array.isArray(s?.players) ? s.players.slice(0, 2) : [],
      game: s?.game ?? null,
      note: typeof s?.note === "string" ? s.note : "",
    };
    tell();
  },
  // sat down somewhere (ask what's on), or got up
  sat(at: boolean) {
    seated = at;
    current = { kind: null, players: [], game: null, note: "" };
    if (at) tableGame.send({ a: "look" });
    tell();
  },
  side(): number {
    return current.players.findIndex((p) => p?.id === tableGame.me());
  },
  on(f: () => void) {
    listeners.add(f);
    return () => listeners.delete(f);
  },
};
