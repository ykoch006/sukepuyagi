// the terminal: a pretend shell over a pretend filesystem. it never runs
// a real command, never touches the server or your computer's files, and
// never evaluates anything you type: each line is split into words and
// looked up in the table below, and that's all. what it can show about
// you is only what the laptop already shows you (your own apps and folders).

export type Env = {
  apps: { id: string; title: string }[];
  folders: { name: string; items: string[] }[];
  open: (id: string) => void;
  theme: (name?: string) => string[] | string;
  now: () => Date;
};
export type Out = { text: string; clear?: boolean };

const FORTUNES = [
  "a quiet hour is worth two loud ones.",
  "the kettle is always nearly boiling.",
  "someone at the next table is also pretending to work.",
  "your plants forgive you.",
  "one more page, then a break.",
  "the cat has opinions about your posture.",
];
const MAX_LINE = 400;

// split a line into words, keeping "quoted words" together
export function words(line: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line.slice(0, MAX_LINE)))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

export function createShell(env: Env) {
  let cwd = "/";
  const history: string[] = [];
  const dirs = () => env.folders.map((f) => f.name.replace(/\//g, "-"));
  const inDir = (d: string) => env.folders.find((f) => f.name.replace(/\//g, "-") === d);
  const resolve = (p = "") => {
    if (!p) return cwd;
    if (p === "~") return "/";
    const parts = (p.startsWith("/") ? p : `${cwd}/${p}`).split("/").filter(Boolean);
    const stack: string[] = [];
    for (const x of parts) {
      if (x === ".") continue;
      if (x === "..") stack.pop();
      else stack.push(x);
    }
    return "/" + stack.join("/");
  };
  const listing = (path: string): string[] | null => {
    if (path === "/") return [...dirs().map((d) => d + "/"), ...env.apps.filter((a) => !env.folders.some((f) => f.items.includes(a.id))).map((a) => a.id)];
    const d = inDir(path.slice(1));
    return d && !path.slice(1).includes("/") ? d.items : null;
  };

  const COMMANDS: Record<string, { help: string; run: (args: string[]) => string }> = {
    help: { help: "this list", run: () => Object.entries(COMMANDS).map(([k, v]) => `${k.padEnd(9)}${v.help}`).join("\n") },
    ls: {
      help: "what's here (your desktop and folders)",
      run: (a) => {
        const l = listing(resolve(a[0]));
        return l ? l.join("  ") || "(empty)" : `ls: no such folder: ${a[0]}`;
      },
    },
    cd: {
      help: "go into a folder (cd .. to go back)",
      run: (a) => {
        const p = a[0] ? resolve(a[0]) : "/";
        if (!listing(p)) return `cd: no such folder: ${a[0]}`;
        cwd = p;
        return "";
      },
    },
    pwd: { help: "where you are", run: () => cwd },
    open: {
      help: "open an app: open notes",
      run: (a) => {
        const id = a[0]?.toLowerCase();
        const app = env.apps.find((x) => x.id === id || x.title.toLowerCase() === id);
        if (!app) return `open: no app called ${a[0] ?? "(nothing)"}. try ls`;
        env.open(app.id);
        return `opening ${app.title}…`;
      },
    },
    echo: { help: "say something back", run: (a) => a.join(" ") },
    date: { help: "today's date and time", run: () => env.now().toLocaleString() },
    cal: {
      help: "this month",
      run: () => {
        const d = env.now();
        const first = new Date(d.getFullYear(), d.getMonth(), 1);
        const days = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
        const head = first.toLocaleDateString([], { month: "long", year: "numeric" });
        const rows = ["mo tu we th fr sa su"];
        let row = "   ".repeat((first.getDay() + 6) % 7);
        for (let i = 1; i <= days; i++) {
          row += String(i).padStart(2) + " ";
          if ((first.getDay() + 6 + i) % 7 === 0) {
            rows.push(row.trimEnd());
            row = "";
          }
        }
        if (row) rows.push(row.trimEnd());
        return [head, ...rows].join("\n");
      },
    },
    whoami: { help: "who you are here", run: () => "a regular. (that's all this terminal knows.)" },
    fortune: { help: "a little saying", run: () => FORTUNES[Math.floor(env.now().getTime() / 1000) % FORTUNES.length] },
    theme: {
      help: "list themes, or switch: theme paper",
      run: (a) => {
        const r = env.theme(a[0]);
        return Array.isArray(r) ? r.join("  ") : r;
      },
    },
    history: { help: "what you've typed", run: () => history.map((h, i) => `${String(i + 1).padStart(3)}  ${h}`).join("\n") },
    clear: { help: "wipe the screen", run: () => "" },
    uname: { help: "what this is", run: () => "cafe-os 1.0 (a pretend computer inside a pretend café)" },
  };
  // things people try, answered kindly
  const SILLY: Record<string, string> = {
    sudo: "nice try. there's no one to be root over here.",
    rm: "nothing here can be deleted from the terminal. (that's on purpose.)",
    exit: "close the window to leave. the café will still be here.",
    vim: "you're stuck in vim now. just kidding: there's no vim.",
    ssh: "this terminal doesn't go anywhere. it's a pretend one.",
    curl: "this terminal doesn't go anywhere. it's a pretend one.",
    node: "no code runs here. it's a pretend terminal.",
    python: "no code runs here. it's a pretend terminal.",
  };

  return {
    get cwd() {
      return cwd;
    },
    history: () => [...history],
    run(line: string): Out {
      const w = words(line);
      if (!w.length) return { text: "" };
      history.push(line.slice(0, MAX_LINE));
      if (history.length > 100) history.shift();
      const [cmd, ...args] = w;
      const name = cmd.toLowerCase();
      if (name === "clear") return { text: "", clear: true };
      if (Object.hasOwn(COMMANDS, name)) return { text: COMMANDS[name].run(args) };
      if (Object.hasOwn(SILLY, name)) return { text: SILLY[name] };
      return { text: `${cmd}: not a command here. type help` };
    },
    complete(partial: string): string[] {
      const w = words(partial);
      if (w.length <= 1 && !partial.endsWith(" ")) return Object.keys(COMMANDS).filter((k) => k.startsWith((w[0] ?? "").toLowerCase()));
      const last = partial.endsWith(" ") ? "" : w[w.length - 1];
      const pool = w[0] === "open" ? env.apps.map((a) => a.id) : (listing(cwd) ?? []);
      return pool.filter((x) => x.startsWith(last));
    },
  };
}
