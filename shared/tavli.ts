// tavli, the portes game (backgammon's rules, without the doubling cube).
// shared by the browser and the server, which checks every move with it.
// plain typescript with nothing but types to strip, so node runs it as is.
//
// the board is 24 points, indexed 0..23. player 0 moves down (23 → 0) and
// bears off below 0; player 1 moves up (0 → 23) and bears off above 23.
// points[i] > 0: that many of player 0's checkers; < 0: player 1's.

export type Player = 0 | 1;
export type Step = { from: number; to: number; die: number };
// from: a point, or BAR; to: a point, or OFF
export const BAR = -1;
export const OFF = 24;

export type Game = {
  points: number[];
  bar: [number, number];
  off: [number, number];
  turn: Player;
  // dice still to use this turn (doubles give four)
  dice: number[];
  // the roll as thrown, for showing
  rolled: [number, number] | null;
  winner: Player | null;
};

export function newGame(first: Player): Game {
  const points = new Array<number>(24).fill(0);
  points[23] = 2;
  points[12] = 5;
  points[7] = 3;
  points[5] = 5;
  points[0] = -2;
  points[11] = -5;
  points[16] = -3;
  points[18] = -5;
  return { points, bar: [0, 0], off: [0, 0], turn: first, dice: [], rolled: null, winner: null };
}

export const rollDice = (rand: () => number = Math.random): [number, number] => [1 + Math.floor(rand() * 6), 1 + Math.floor(rand() * 6)];

export function startTurn(g: Game, roll: [number, number]) {
  g.rolled = roll;
  g.dice = roll[0] === roll[1] ? [roll[0], roll[0], roll[0], roll[0]] : [roll[0], roll[1]];
}

const sign = (p: Player) => (p === 0 ? 1 : -1);
const mine = (g: Game, p: Player, i: number) => g.points[i] * sign(p) > 0;
const count = (g: Game, p: Player, i: number) => Math.max(0, g.points[i] * sign(p));
// where a checker lands, before bearing off is considered
const target = (p: Player, from: number, die: number) => (from === BAR ? (p === 0 ? 24 - die : die - 1) : p === 0 ? from - die : from + die);
const home = (p: Player, i: number) => (p === 0 ? i <= 5 : i >= 18);
// how far a checker on i is from bearing off
const pips = (p: Player, i: number) => (p === 0 ? i + 1 : 24 - i);

function allHome(g: Game, p: Player) {
  if (g.bar[p]) return false;
  for (let i = 0; i < 24; i++) if (mine(g, p, i) && !home(p, i)) return false;
  return true;
}

// one checker, one die, ignoring whether the whole turn could do better
function singleSteps(g: Game, p: Player, die: number): Step[] {
  const out: Step[] = [];
  const sources = g.bar[p] ? [BAR] : [...Array(24).keys()].filter((i) => mine(g, p, i));
  for (const from of sources) {
    const to = target(p, from, die);
    if (to < 0 || to > 23) {
      // bearing off: all home, and either the exact roll or nothing further back
      if (from === BAR || !allHome(g, p)) continue;
      const need = pips(p, from);
      if (need === die) out.push({ from, to: OFF, die });
      else if (need < die) {
        let further = false;
        for (let i = 0; i < 24; i++) if (mine(g, p, i) && pips(p, i) > need) further = true;
        if (!further) out.push({ from, to: OFF, die });
      }
      continue;
    }
    // blocked by two or more of theirs
    if (g.points[to] * sign(p) < -1) continue;
    out.push({ from, to, die });
  }
  return out;
}

export function apply(g: Game, s: Step) {
  const p = g.turn;
  const sg = sign(p);
  if (s.from === BAR) g.bar[p]--;
  else g.points[s.from] -= sg;
  if (s.to === OFF) g.off[p]++;
  else {
    // a lone checker of theirs is hit and goes to the bar
    if (g.points[s.to] === -sg) {
      g.points[s.to] = 0;
      g.bar[p === 0 ? 1 : 0]++;
    }
    g.points[s.to] += sg;
  }
  g.dice.splice(g.dice.indexOf(s.die), 1);
  if (g.off[p] === 15) {
    g.winner = p;
    g.dice = [];
  }
}

const clone = (g: Game): Game => ({ ...g, points: g.points.slice(), bar: [g.bar[0], g.bar[1]], off: [g.off[0], g.off[1]], dice: g.dice.slice() });

// the most dice this turn can use from here (and the biggest single die, if only one fits)
function best(g: Game): { used: number; top: number } {
  if (g.winner !== null || !g.dice.length) return { used: 0, top: 0 };
  let result = { used: 0, top: 0 };
  for (const die of new Set(g.dice)) {
    for (const s of singleSteps(g, g.turn, die)) {
      const next = clone(g);
      apply(next, s);
      const rest = best(next);
      const used = 1 + rest.used;
      const top = Math.max(die, rest.top);
      if (used > result.used || (used === result.used && top > result.top)) result = { used, top };
      if (result.used === g.dice.length) return result;
    }
  }
  return result;
}

// the steps you may take now: ones that still let the turn use as many dice as
// possible (and, if only one die can be used, the larger one)
export function legalSteps(g: Game): Step[] {
  if (g.winner !== null || !g.dice.length) return [];
  const goal = best(g);
  if (!goal.used) return [];
  const out: Step[] = [];
  for (const die of new Set(g.dice)) {
    for (const s of singleSteps(g, g.turn, die)) {
      const next = clone(g);
      apply(next, s);
      const rest = best(next);
      if (1 + rest.used === goal.used && Math.max(die, rest.top) === goal.top) out.push(s);
    }
  }
  return out;
}

export const isLegal = (g: Game, s: Step) => legalSteps(g).some((l) => l.from === s.from && l.to === s.to && l.die === s.die);

// pass the dice once nothing more can be moved
export function turnDone(g: Game) {
  return g.winner !== null || legalSteps(g).length === 0;
}

export function nextTurn(g: Game, roll: [number, number]) {
  g.turn = g.turn === 0 ? 1 : 0;
  startTurn(g, roll);
}

// the house: a simple player for when you're on your own. it prefers bearing
// off, hitting, and making safe points, and avoids leaving lone checkers.
export function houseStep(g: Game, rand: () => number = Math.random): Step | null {
  const steps = legalSteps(g);
  if (!steps.length) return null;
  const p = g.turn;
  const score = (s: Step) => {
    const next = clone(g);
    apply(next, s);
    let v = 0;
    if (s.to === OFF) v += 6;
    if (s.to !== OFF && g.points[s.to] === -sign(p)) v += 4;
    if (s.to !== OFF && count(next, p, s.to) === 2) v += 3;
    for (let i = 0; i < 24; i++) if (count(next, p, i) === 1) v -= 1.2;
    return v + rand() * 0.5;
  };
  return steps.reduce((a, b) => (score(b) > score(a) ? b : a));
}
