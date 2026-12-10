// titles for coming back. for guests, counted in this browser (days you've
// come in, and minutes you've spent here) and shown only to you; signed in,
// the server counts them and everyone else sees the title it works out.

import AURA from "../shared/aura.json";

const STORE = "sukepuyagi.visits";

type Visits = { days: number; last: string; minutes: number };

// from the top: the first one you qualify for is yours. the same ladder the
// server uses for signed-in people
const LADDER: { id: string; label: string; days: number; minutes: number }[] = AURA.ladder;

export const titleLabel = (id: string | undefined) => LADDER.find((t) => t.id === id)?.label ?? null;

const today = () => new Date().toISOString().slice(0, 10);

function load(): Visits {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? "");
    if (typeof v.days === "number" && typeof v.minutes === "number" && typeof v.last === "string") return v;
  } catch {}
  return { days: 0, last: "", minutes: 0 };
}

const save = (v: Visits) => localStorage.setItem(STORE, JSON.stringify(v));

// start counting. onChange runs when you move up a rung (not on the first call)
export function trackVisits(onChange: (id: string, label: string) => void) {
  const v = load();
  if (v.last !== today()) {
    v.days += 1;
    v.last = today();
    save(v);
  }
  let current = pick(v).id;
  // a minute counts while the tab is open and showing
  const timer = window.setInterval(() => {
    if (document.hidden) return;
    const now = load();
    now.minutes += 1;
    if (now.last !== today()) {
      now.days += 1;
      now.last = today();
    }
    save(now);
    const t = pick(now);
    if (t.id !== current) {
      current = t.id;
      onChange(t.id, t.label);
    }
  }, 60000);
  return {
    get title() {
      return current;
    },
    stop: () => clearInterval(timer),
  };
}

// either enough days, or enough time spent, earns a rung
function pick(v: Visits) {
  return LADDER.find((t) => v.days >= t.days || v.minutes >= t.minutes) ?? LADDER[LADDER.length - 1];
}
