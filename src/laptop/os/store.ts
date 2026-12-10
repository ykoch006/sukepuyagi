// personal data for the laptop: the desktop's layout, settings, and later
// each app's own things. one way in for all of them: a key, the defaults, a
// check for what comes back out of storage, and saves that wait a moment so
// dragging a window doesn't write on every pixel.
//
// for now everything lives in this browser. signed-in people will get a
// second backend that also keeps it on the café's server (docs/LAPTOP_UPDATE.md);
// apps won't need to change for that.

export type Backend = {
  read(key: string): unknown;
  write(key: string, value: unknown): boolean;
};

export const browserBackend: Backend = {
  read(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? undefined : JSON.parse(raw);
    } catch {
      return undefined;
    }
  },
  write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
};

const SAVE_AFTER = 400;
const pending = new Set<() => void>();
// leaving the page: write whatever's still waiting
addEventListener("pagehide", () => pending.forEach((f) => f()));

export type Stored<T> = {
  readonly value: T;
  update(patch: Partial<T>): void;
  // write now rather than in a moment
  flush(): void;
  onChange(f: (value: T) => void): void;
};

// clean takes whatever was stored (maybe old, maybe edited by hand) and
// returns what's usable of it; anything missing comes from the defaults
export function stored<T extends object>(key: string, defaults: T, clean: (raw: Record<string, unknown>) => Partial<T>, backend: Backend = browserBackend): Stored<T> {
  const raw = backend.read(key);
  let value: T = { ...structuredClone(defaults), ...(raw && typeof raw === "object" ? clean(raw as Record<string, unknown>) : {}) };
  let timer = 0;
  const listeners: ((v: T) => void)[] = [];
  const write = () => {
    clearTimeout(timer);
    timer = 0;
    pending.delete(write);
    backend.write(key, value);
  };
  return {
    get value() {
      return value;
    },
    update(patch) {
      value = { ...value, ...patch };
      listeners.forEach((f) => f(value));
      clearTimeout(timer);
      timer = window.setTimeout(write, SAVE_AFTER);
      pending.add(write);
    },
    flush: write,
    onChange(f) {
      listeners.push(f);
    },
  };
}

// small checks for clean functions
export const pickOne = <T extends string>(v: unknown, options: readonly T[]): T | undefined => (options.includes(v as T) ? (v as T) : undefined);
export const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined);
export const num = (v: unknown, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);
// a copy of an object with the undefined fields left out, so defaults show through
export const defined = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
