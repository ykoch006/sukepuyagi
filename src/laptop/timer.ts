// a pomodoro timer: focus, then a short break, and a long break after a few
// rounds. lengths and behaviour are yours to set. it keeps time by the clock
// (not by counting ticks), so it stays right in a background tab or across a
// reload, and it carries on while the laptop is shut.

export type TimerSettings = { focus: number; short: number; long: number; rounds: number; autoStart: boolean; chime: boolean };
export type Phase = "focus" | "short" | "long";
type State = { phase: Phase; round: number; endsAt: number | null; left: number; task?: string | null };

const SETTINGS = "sukepuyagi.timer";
const STATE = "sukepuyagi.timer.state";
const DEFAULTS: TimerSettings = { focus: 25, short: 5, long: 15, rounds: 4, autoStart: false, chime: true };
export const PHASE_NAME: Record<Phase, string> = { focus: "focus", short: "break", long: "long break" };

const load = <T>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return { ...fallback, ...JSON.parse(raw) };
  } catch {}
  return structuredClone(fallback);
};
const save = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
};

export class Pomodoro {
  settings = load(SETTINGS, DEFAULTS);
  private state: State;
  // a phase ended: what it was, and what's next
  // task: what the focus that ended was for, if anything
  onEnd: ((ended: Phase, next: Phase, task: string | null) => void) | null = null;

  constructor() {
    this.state = load<State>(STATE, { phase: "focus", round: 1, endsAt: null, left: this.length("focus") });
    window.setInterval(() => this.check(), 500);
  }

  get phase() {
    return this.state.phase;
  }
  get round() {
    return this.state.round;
  }
  get running() {
    return this.state.endsAt !== null;
  }
  // seconds left in this phase
  get left() {
    const s = this.state;
    return Math.max(0, s.endsAt === null ? s.left : (s.endsAt - Date.now()) / 1000);
  }
  // seconds this phase lasts in all
  get total() {
    return this.length(this.state.phase);
  }

  start() {
    if (this.running) return;
    this.state.endsAt = Date.now() + this.left * 1000;
    this.store();
  }
  pause() {
    if (!this.running) return;
    this.state.left = this.left;
    this.state.endsAt = null;
    this.store();
  }
  // back to the start of this phase
  reset() {
    this.state = { ...this.state, endsAt: null, left: this.length(this.state.phase) };
    this.store();
  }
  // start over from the first focus
  restart() {
    this.state = { phase: "focus", round: 1, endsAt: null, left: this.length("focus") };
    this.store();
  }
  skip() {
    this.advance(false);
  }
  // "focus on this": a focus phase from its start, for this task
  focusOn(task: string) {
    this.state = { ...this.state, phase: "focus", endsAt: null, left: this.length("focus"), task: task.slice(0, 120) };
    this.start();
  }
  // what this focus (or the next one) is for, without starting it
  setTask(task: string) {
    this.state = { ...this.state, task: task.trim().slice(0, 120) || null };
    this.store();
  }
  // the task this focus is for, if one was picked
  get task() {
    return this.state.phase === "focus" ? (this.state.task ?? null) : null;
  }

  set(patch: Partial<TimerSettings>) {
    const was = this.total;
    Object.assign(this.settings, patch);
    save(SETTINGS, this.settings);
    // a stopped timer at the start of its phase takes the new length straight away
    if (!this.running && Math.abs(this.state.left - was) < 1) this.state.left = this.total;
    this.store();
  }

  private length(phase: Phase) {
    return Math.round(this.settings[phase] * 60);
  }

  private check() {
    if (this.running && this.left <= 0) this.advance(true);
  }

  private advance(ended: boolean) {
    const s = this.state;
    const from = s.phase;
    const task = from === "focus" ? (s.task ?? null) : null;
    let next: Phase;
    if (from === "focus") next = s.round >= this.settings.rounds ? "long" : "short";
    else {
      next = "focus";
      s.round = from === "long" ? 1 : s.round + 1;
    }
    s.phase = next;
    // a task is for one focus
    if (from === "focus") s.task = null;
    s.left = this.length(next);
    s.endsAt = ended && this.settings.autoStart ? Date.now() + s.left * 1000 : null;
    this.store();
    if (ended) this.onEnd?.(from, next, task);
  }

  private store() {
    save(STATE, this.state);
  }
}

export const clock = (seconds: number) => {
  const s = Math.ceil(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
