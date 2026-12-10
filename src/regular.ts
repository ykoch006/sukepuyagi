// titles for coming back: counted in this browser (days you've come in, and
// minutes you've spent here), shown under your name to everyone else.

const STORE = "sukepuyagi.visits";

type Visits = { days: number; last: string; minutes: number };

// from the top: the first one you qualify for is yours
const LADDER: { id: string; label: string; days: number; minutes: number }[] = [
  { id: "furniture", label: "part of the furniture", days: 50, minutes: 4000 },
  { id: "favourite", label: "barista's favourite", days: 25, minutes: 1500 },
  { id: "local", label: "local", days: 12, minutes: 600 },
  { id: "regular", label: "regular", days: 5, minutes: 180 },
  { id: "visitor", label: "visitor", days: 2, minutes: 45 },
  { id: "new-face", label: "new face", days: 0, minutes: 0 },
];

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
