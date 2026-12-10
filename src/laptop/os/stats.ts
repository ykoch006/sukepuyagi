// counting your own statistics while the café is open: a visit per page load,
// and each minute whether you're here, seated, and focusing. kept as this
// browser's counts with the laptop's other private things (statsdata.ts). they
// go into storage every few minutes rather than every minute, so an account
// doesn't write to the server all the time.

import { bump, cleanCounts, type Counts, type FIELDS } from "./statsdata";
import { newId, type Vault } from "./vault";
import { today } from "../apps/days";

const DEVICE = "sukepuyagi.device";
const SAVE_EVERY = 5 * 60_000;

export const deviceId = () => {
  try {
    let id = localStorage.getItem(DEVICE);
    if (!id || !/^[a-z0-9]{10}$/.test(id)) {
      id = newId().slice(0, 10);
      localStorage.setItem(DEVICE, id);
    }
    return id;
  } catch {
    return "nostorage0";
  }
};

export function startStats(vault: Vault, now: { seated: () => boolean; focusing: () => boolean }) {
  const counts = vault.collection<Counts>("stat", cleanCounts);
  const id = `stats-${deviceId()}`;
  // counted but not written yet
  let waiting: [string, (typeof FIELDS)[number], number][] = [];
  const add = (field: (typeof FIELDS)[number], by = 1) => waiting.push([today(), field, by]);
  const save = () => {
    if (!waiting.length) return;
    let c = counts.get(id) ?? { days: {} };
    for (const [d, f, by] of waiting) c = bump(c, d, f, by);
    waiting = [];
    counts.put({ days: c.days }, id);
  };
  add("visits");
  window.setInterval(() => {
    add("here");
    if (now.seated()) add("seated");
    if (now.focusing()) add("focus");
  }, 60_000);
  window.setInterval(save, SAVE_EVERY);
  addEventListener("pagehide", save);
  // a little after arriving, so the visit is kept even on a short stay
  window.setTimeout(save, 20_000);
  return {
    // a focus finished
    session() {
      add("sessions");
      save();
    },
    save,
  };
}
