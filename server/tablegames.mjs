// chess and reversi at a table: one game per table, two players, every move
// checked here with the same rules the laptop uses (shared/). like tavli:
// you play at the table you're sitting at; walking away mid-game hands the
// win to whoever stayed. nothing is trusted from the client but "which
// square": who you are and which side you're on come from the connection.

import * as Chess from "../shared/chess.ts";
import * as Reversi from "../shared/reversi.ts";

export const KINDS = ["chess", "reversi"];

/** @param {{nameOf: (id: number) => string}} o */
export function createTableGames({ nameOf }) {
  /** @type {Map<string, {kind: "chess" | "reversi", players: (number | null)[], game: any, note: string, over: boolean}>} */
  const games = new Map();

  // what everyone at the table sees. chess positions seen (for repetition)
  // stay here: the board, whose turn and the result are enough to show it
  function state(table) {
    const g = games.get(table);
    if (!g) return { t: "tgame", table, kind: null, players: [], game: null, note: "" };
    const game = !g.game ? null : g.kind === "chess" ? { board: g.game.board, turn: g.game.turn, castle: g.game.castle, ep: g.game.ep, quiet: g.game.quiet, result: g.game.result } : g.game;
    return { t: "tgame", table, kind: g.kind, players: g.players.map((id) => (id === null ? null : { id, name: nameOf(id) })), game, note: g.note };
  }

  const finished = (g) => (g.kind === "chess" ? !!g.game?.result : !!g.game?.over);
  // whose turn: chess white and reversi dark are players[0]
  const turnOf = (g) => (g.kind === "chess" ? (g.game.turn === "w" ? 0 : 1) : g.game.turn === 1 ? 0 : 1);

  return {
    state,
    /** @returns {boolean} whether the table should hear about it */
    join(table, id, kind) {
      if (!KINDS.includes(kind)) return false;
      let g = games.get(table);
      // a finished game, or an empty one of another kind, makes way
      if (g && (finished(g) || (!g.game && g.kind !== kind && !g.players.length))) g = undefined;
      if (g && g.kind !== kind) return false;
      if (!g) games.set(table, (g = { kind, players: [], game: null, note: "", over: false }));
      if (g.players.includes(id) || g.players.length >= 2) return false;
      g.players.push(id);
      g.note = g.players.length === 1 ? `${nameOf(id)} wants to play ${kind}` : "";
      if (g.players.length === 2) {
        // sides by chance
        if (Math.random() < 0.5) g.players.reverse();
        g.game = kind === "chess" ? Chess.start() : Reversi.start();
      }
      return true;
    },
    move(table, id, msg) {
      const g = games.get(table);
      if (!g?.game || finished(g) || g.players[turnOf(g)] !== id) return false;
      if (g.kind === "chess") {
        const promo = ["q", "r", "b", "n"].includes(msg?.promo) ? msg.promo : undefined;
        if (!Number.isInteger(msg?.from) || !Number.isInteger(msg?.to)) return false;
        const next = Chess.play(g.game, { from: msg.from, to: msg.to, promo });
        if (!next) return false;
        g.game = next;
        const r = next.result;
        g.note = !r ? "" : r.winner ? `${nameOf(g.players[r.winner === "w" ? 0 : 1])} won: ${r.why}` : `a draw: ${r.why}`;
      } else {
        if (!Number.isInteger(msg?.at)) return false;
        const next = Reversi.play(g.game, msg.at);
        if (!next) return false;
        g.game = next;
        if (next.over) {
          const { dark, light } = Reversi.count(next);
          g.note = dark === light ? `a draw: ${dark}–${light}` : `${nameOf(g.players[dark > light ? 0 : 1])} won: ${Math.max(dark, light)}–${Math.min(dark, light)}`;
        } else g.note = next.passed ? `${nameOf(g.players[turnOf(g) === 0 ? 1 : 0])} had to pass` : "";
      }
      return true;
    },
    resign(table, id) {
      const g = games.get(table);
      if (!g?.game || finished(g)) return false;
      const side = g.players.indexOf(id);
      if (side < 0) return false;
      if (g.kind === "chess") g.game = Chess.resign(g.game, side === 0 ? "w" : "b");
      else g.game = { ...g.game, over: true };
      g.note = `${nameOf(id)} resigned`;
      return true;
    },
    // someone left their seat or the café: returns the tables to tell
    leave(id) {
      const told = [];
      for (const [table, g] of games) {
        const side = g.players.indexOf(id);
        if (side < 0) continue;
        if (g.game && !finished(g)) {
          if (g.kind === "chess") g.game = Chess.resign(g.game, side === 0 ? "w" : "b");
          else g.game = { ...g.game, over: true };
          g.note = `${nameOf(id)} left the game`;
        } else if (!g.game) g.note = "";
        if (g.game) g.players[side] = null;
        else g.players.splice(side, 1);
        if (g.players.every((p) => p === null)) games.delete(table);
        told.push(table);
      }
      return told;
    },
    // a game under way with them in it
    live: (id) => [...games.values()].some((g) => g.game && !finished(g) && g.players.includes(id)),
    // back from a dropped connection under a new id
    rebind(from, to) {
      for (const g of games.values()) g.players = g.players.map((p) => (p === from ? to : p));
    },
    // a line for the tables where they're mid-game
    note(id, text) {
      const told = [];
      for (const [table, g] of games)
        if (g.game && !finished(g) && g.players.includes(id)) {
          g.note = text;
          told.push(table);
        }
      return told;
    },
    playing: (id) => [...games.entries()].filter(([, g]) => g.players.includes(id)).map(([t]) => t),
  };
}
