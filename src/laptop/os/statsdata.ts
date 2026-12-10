// your own statistics: minutes in the café, seated and focusing, focus
// sessions finished and visits, counted by day. each browser keeps its own
// counts (so two devices never overwrite each other's day) and the stats app
// adds them up. plain functions with no imports, so node can test them.

export type Day = { here: number; seated: number; focus: number; sessions: number; visits: number };
export type Counts = { days: Record<string, Day> };
export const FIELDS = ["here", "seated", "focus", "sessions", "visits"] as const;
// how many days a browser keeps
export const KEEP_DAYS = 180;

const zero = (): Day => ({ here: 0, seated: 0, focus: 0, sessions: 0, visits: 0 });
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export function cleanCounts(raw: any): Counts {
  const days: Record<string, Day> = {};
  if (raw && typeof raw.days === "object" && raw.days)
    for (const [d, v] of Object.entries(raw.days as Record<string, any>)) {
      if (!DAY.test(d) || !v || typeof v !== "object") continue;
      const day = zero();
      for (const f of FIELDS) day[f] = Number.isFinite(v[f]) && v[f] > 0 ? Math.min(Math.floor(v[f]), 24 * 60 * 3) : 0;
      days[d] = day;
    }
  return { days };
}

// add to one field of one day, dropping the oldest days past KEEP_DAYS
export function bump(c: Counts, day: string, field: (typeof FIELDS)[number], by = 1): Counts {
  const days = { ...c.days, [day]: { ...(c.days[day] ?? zero()), [field]: (c.days[day]?.[field] ?? 0) + by } };
  const keys = Object.keys(days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) delete days[k];
  return { days };
}

// every browser's counts added together
export function total(all: Counts[]): Record<string, Day> {
  const out: Record<string, Day> = {};
  for (const c of all)
    for (const [d, v] of Object.entries(c.days)) {
      const t = (out[d] ??= zero());
      for (const f of FIELDS) t[f] += v[f];
    }
  return out;
}

// the counts for each of these days (zeros where there's nothing)
export const series = (days: Record<string, Day>, list: string[]) => list.map((d) => ({ day: d, ...(days[d] ?? zero()) }));

export const sum = (rows: Day[], field: (typeof FIELDS)[number]) => rows.reduce((n, r) => n + r[field], 0);

export const hours = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60 ? `${min % 60} min` : ""}`.trim());
