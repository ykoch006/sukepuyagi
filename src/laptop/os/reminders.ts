// calendar reminders, while the café is open in a tab: checked every half
// minute, each one said once (in the chat, with the laptop's chime if sounds
// are on). nothing is sent anywhere and no browser notifications are asked
// for.

import { remindAt } from "../apps/days";
import { cleanEvent, type CalEvent } from "../apps/events";
import type { Vault } from "./vault";

const SAID = "sukepuyagi.reminded";
// a reminder missed by more than this (the café wasn't open) isn't said late
const LATE = 30 * 60_000;

export function startReminders(vault: Vault, say: (text: string) => void) {
  const events = vault.collection<CalEvent>("event", cleanEvent);
  const said = new Set<string>(
    (() => {
      try {
        return JSON.parse(localStorage.getItem(SAID) || "[]");
      } catch {
        return [];
      }
    })(),
  );
  const check = () => {
    const now = Date.now();
    let changed = false;
    for (const e of events.all()) {
      if (e.remind < 0) continue;
      const at = remindAt(e.day, e.time, e.remind);
      if (at === null || at > now || now - at > LATE) continue;
      const key = `${e.id}@${e.day}T${e.time}-${e.remind}`;
      if (said.has(key)) continue;
      said.add(key);
      changed = true;
      say(e.remind === 0 ? `now: ${e.title}` : `coming up at ${e.time}: ${e.title}`);
    }
    if (changed) {
      // only the recent ones are worth remembering
      const keep = [...said].slice(-200);
      try {
        localStorage.setItem(SAID, JSON.stringify(keep));
      } catch {}
    }
  };
  window.setInterval(check, 30_000);
  window.setTimeout(check, 3000);
}
