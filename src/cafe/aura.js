// aura, for now kept in this browser: earned while you sit and work, spent on
// special pieces. phase 4 moves the balance and what you own to the server,
// where it can't be edited; this is the stand-in until then.
export const PRICES = {
    "cat-ears": 60,
    blindfold: 120,
    "high-collar": 150,
    ushanka: 140,
    "hunting-hat": 180,
    suit: 240,
};
// aura a minute while seated
export const RATE = 1;
const STORE = "sukepuyagi.aura";
export class Aura {
    balance = 0;
    owned = new Set();
    listeners = [];
    constructor() {
        try {
            const raw = localStorage.getItem(STORE);
            if (raw) {
                const s = JSON.parse(raw);
                this.balance = Math.max(0, Number(s.balance) || 0);
                this.owned = new Set((s.owned ?? []).filter((id) => id in PRICES));
            }
        }
        catch { }
    }
    onChange(f) {
        this.listeners.push(f);
    }
    // whole points only change the display, so only tell anyone when one ticks over
    earn(minutes) {
        const before = Math.floor(this.balance);
        this.balance += minutes * RATE;
        this.save();
        if (Math.floor(this.balance) !== before)
            this.emit();
    }
    buy(id) {
        if (this.owned.has(id) || this.balance < PRICES[id])
            return false;
        this.balance -= PRICES[id];
        this.owned.add(id);
        this.save();
        this.emit();
        return true;
    }
    emit() {
        this.listeners.forEach((f) => f());
    }
    save() {
        try {
            localStorage.setItem(STORE, JSON.stringify({ balance: this.balance, owned: [...this.owned] }));
        }
        catch { }
    }
}
