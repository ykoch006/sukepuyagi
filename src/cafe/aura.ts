import type { SpecialId } from "./character";
import AURA from "../../shared/aura.json";

// aura: earned while you sit and work, spent on special pieces.
//
// two ways to keep it. as a guest it's counted and kept in this browser, the
// same as it always was. signed in, the café's server counts it and holds the
// balance and what you own; this just shows what the server last said, and
// asks it when you buy something.

export const PRICES = AURA.prices as Record<SpecialId, number>;
// aura a minute while seated
export const RATE: number = AURA.rate;

const STORE = "sukepuyagi.aura";
type Saved = { balance: number; owned: SpecialId[] };
export type Held = { balance: number; owned: SpecialId[] };

export class Aura {
  private local = { balance: 0, owned: new Set<SpecialId>() };
  // what the server says, when you're signed in
  private held: { balance: number; owned: Set<SpecialId> } | null = null;
  // asked the server for this; waiting to hear
  private pending = new Map<SpecialId, (ok: boolean) => void>();
  // set when signed in: how to ask the server to buy something
  ask: ((id: SpecialId) => boolean) | null = null;
  private listeners: (() => void)[] = [];

  constructor() {
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) {
        const s = JSON.parse(raw) as Saved;
        this.local.balance = Math.max(0, Number(s.balance) || 0);
        this.local.owned = new Set((s.owned ?? []).filter((id) => id in PRICES));
      }
    } catch {}
  }

  get server() {
    return this.held !== null;
  }
  get balance() {
    return (this.held ?? this.local).balance;
  }
  get owned(): ReadonlySet<SpecialId> {
    return (this.held ?? this.local).owned;
  }

  onChange(f: () => void) {
    this.listeners.push(f);
  }

  // signed in (the server's numbers) or not (back to this browser's)
  setServer(h: Held | null) {
    this.held = h && { balance: h.balance, owned: new Set(h.owned.filter((id) => id in PRICES)) };
    for (const [id, done] of this.pending) {
      if (!h || this.held!.owned.has(id)) {
        this.pending.delete(id);
        done(!!h);
      }
    }
    this.emit();
  }

  // the server turned a purchase down
  refused(id: string) {
    const done = this.pending.get(id as SpecialId);
    this.pending.delete(id as SpecialId);
    done?.(false);
  }

  // local only: the server counts its own
  earn(minutes: number) {
    if (this.held) return;
    const before = Math.floor(this.local.balance);
    this.local.balance += minutes * RATE;
    this.save();
    if (Math.floor(this.local.balance) !== before) this.emit();
  }

  // done(true) once it's yours; signed in, that's when the server says so
  buy(id: SpecialId, done: (ok: boolean) => void) {
    if (this.owned.has(id) || this.balance < PRICES[id]) return done(false);
    if (this.held) {
      if (this.pending.has(id) || !this.ask?.(id)) return done(false);
      this.pending.set(id, done);
      return;
    }
    this.local.balance -= PRICES[id];
    this.local.owned.add(id);
    this.save();
    this.emit();
    done(true);
  }

  private emit() {
    this.listeners.forEach((f) => f());
  }

  private save() {
    try {
      localStorage.setItem(STORE, JSON.stringify({ balance: this.local.balance, owned: [...this.local.owned] } satisfies Saved));
    } catch {}
  }
}
