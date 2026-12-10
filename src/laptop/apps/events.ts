// calendar events: shared by the calendar app and the reminders that run
// while the café is open (os/reminders.ts), so those don't need the app.

import { isDay, isTime } from "./days";

export const REMIND = [0, 5, 15, 60, 1440] as const;
export type CalEvent = { title: string; day: string; time: string; deadline: boolean; remind: number };

export const cleanEvent = (r: any): CalEvent | null =>
  r && typeof r === "object" && typeof r.title === "string" && isDay(r.day)
    ? {
        title: r.title.slice(0, 120),
        day: r.day,
        time: isTime(r.time) ? r.time : "",
        deadline: r.deadline === true,
        // -1: no reminder
        remind: REMIND.includes(r.remind) ? r.remind : -1,
      }
    : null;

export const remindName = (m: number) => (m < 0 ? "no reminder" : m === 0 ? "when it starts" : m === 1440 ? "a day before" : m === 60 ? "an hour before" : `${m} min before`);
