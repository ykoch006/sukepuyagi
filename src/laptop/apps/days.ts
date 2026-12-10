// days as "yyyy-mm-dd" in your own time zone, for tasks, the journal and the
// calendar. no imports, so node tests it.

const pad = (n: number) => String(n).padStart(2, "0");

export const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => dayOf(new Date());
export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(fromDay(v).getTime()) && dayOf(fromDay(v)) === v;
export const fromDay = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const addDays = (day: string, n: number) => {
  const d = fromDay(day);
  d.setDate(d.getDate() + n);
  return dayOf(d);
};
export const isTime = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

// the weeks of a month for a calendar grid, starting on monday: each a list of
// 7 days (with the days from either side to fill the first and last week)
export function monthGrid(year: number, month: number): string[][] {
  const first = new Date(year, month, 1);
  const back = (first.getDay() + 6) % 7;
  let day = addDays(dayOf(first), -back);
  const weeks: string[][] = [];
  do {
    const week: string[] = [];
    for (let i = 0; i < 7; i++) {
      week.push(day);
      day = addDays(day, 1);
    }
    weeks.push(week);
  } while (fromDay(day).getMonth() === month);
  return weeks;
}

// when a reminder should go off, in ms, or null if it has no time
export function remindAt(day: string, time: string | undefined, before: number): number | null {
  if (!time || !isTime(time) || !isDay(day)) return null;
  const [h, m] = time.split(":").map(Number);
  const d = fromDay(day);
  d.setHours(h, m, 0, 0);
  return d.getTime() - before * 60_000;
}

// the id of a day's journal entry: one a day
export const journalId = (day: string) => `day-${day.replace(/-/g, "")}`;
