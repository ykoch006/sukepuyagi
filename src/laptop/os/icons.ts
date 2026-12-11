// the laptop's icons: one set, drawn here as little svgs, nothing to
// download. every app is a rounded tile in its own quiet colour with a
// cream line drawing on it; folders are plain folders. the cursors are still
// pixel art (16 by 16), drawn from the grids at the bottom.

const LINE = "#f6efe2";
// tile colour, then the drawing: paths are stroked, "dot:x,y,r" fills a dot
type Art = { tile: string; draw: string[] };
const ART: Record<string, Art> = {
  music: { tile: "#c9785a", draw: ["M10 16V8.2l7-1.6v7.6", "dot:8.4,16,1.9", "dot:15.4,14.4,1.9"] },
  mixtapes: { tile: "#a8608a", draw: ["M7.5 8h9a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 14.5v-5A1.5 1.5 0 0 1 7.5 8z", "M9 16l1.2-2h3.6l1.2 2", "dot:10,11.5,1.2", "dot:14,11.5,1.2"] },
  timer: { tile: "#b85c5c", draw: ["M12 18a5 5 0 1 0 0-10 5 5 0 0 0 0 10z", "M12 13v-2.6", "M10.5 6h3", "M16.3 8.3l.9-.9"] },
  notes: { tile: "#c79a45", draw: ["M8.5 6h7A1.5 1.5 0 0 1 17 7.5v9a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 16.5v-9A1.5 1.5 0 0 1 8.5 6z", "M9.7 10h4.6", "M9.7 12.5h4.6", "M9.7 15h2.6"] },
  tasks: { tile: "#5b9470", draw: ["M7.5 12.5l3 3 6-7"] },
  journal: { tile: "#8466a8", draw: ["M9 6h7a1 1 0 0 1 1 1v11H9.5A1.5 1.5 0 0 1 8 16.5V7a1 1 0 0 1 1-1z", "M8 16.5A1.5 1.5 0 0 1 9.5 15H17", "M11 9.2h3"] },
  calendar: { tile: "#4f80b0", draw: ["M8 7.5h8a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 16V9A1.5 1.5 0 0 1 8 7.5z", "M6.5 10.5h11", "M9.5 6v3", "M14.5 6v3", "dot:12,14,1.1"] },
  files: { tile: "#8c7656", draw: ["M6 9a1 1 0 0 1 1-1h3l1.5 1.5H17a1 1 0 0 1 1 1V16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1z"] },
  regulars: { tile: "#4f9a96", draw: ["M10 12a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z", "M6.5 17.2a3.5 3.5 0 0 1 7 0", "M15.4 12.2a1.8 1.8 0 1 0 0-3.6", "M15 14a3 3 0 0 1 2.8 3.2"] },
  mail: { tile: "#6577ba", draw: ["M7.5 8h9A1.5 1.5 0 0 1 18 9.5v5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 14.5v-5A1.5 1.5 0 0 1 7.5 8z", "M6.6 8.9L12 12.8l5.4-3.9"] },
  guestbook: { tile: "#9c7a4c", draw: ["M8.6 15.4l.8-2.8 5.6-5.6a1.4 1.4 0 0 1 2 2l-5.6 5.6z", "M7 18h10"] },
  noticeboard: { tile: "#a8774e", draw: ["M7.5 7h9A1.5 1.5 0 0 1 18 8.5v7a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 15.5v-7A1.5 1.5 0 0 1 7.5 7z", "M8.8 10.5h3", "M8.8 13h6.4", "dot:15.2,10.3,1.1"] },
  album: { tile: "#5d6a8a", draw: ["M6.5 9.5a1.5 1.5 0 0 1 1.5-1.5h6a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5H8a1.5 1.5 0 0 1-1.5-1.5z", "M15.5 11l2.5-1.5v5L15.5 13", "dot:9.2,10.4,.9"] },
  stats: { tile: "#468f84", draw: ["M8 17v-4", "M12 17V7.5", "M16 17v-6.5"] },
  look: { tile: "#a5658f", draw: ["M12 6.5a5.5 5.5 0 1 0 0 11c1 0 1.4-.8.9-1.6-.5-.8 0-1.7 1-1.7h1.6a2.5 2.5 0 0 0 2.5-2.5c0-2.9-2.7-5.2-6-5.2z", "dot:9.3,11.4,.9", "dot:11.2,9,.9", "dot:14.2,9.2,.9"] },
  solitaire: { tile: "#3d7656", draw: ["M9.5 6.5h5A1.5 1.5 0 0 1 16 8v8a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 8 16V8a1.5 1.5 0 0 1 1.5-1.5z", "M12 14.6l-1.9-1.9a1.2 1.2 0 0 1 1.9-1.4 1.2 1.2 0 0 1 1.9 1.4z"] },
  minesweeper: { tile: "#6f7d52", draw: ["dot:12,12.5,3.3", "M12 7v1.4", "M12 16.6V18", "M6.5 12.5h1.4", "M16.1 12.5h1.4", "M8.3 8.8l1 1", "M14.7 15.2l1 1", "M15.7 8.8l-1 1", "M9.3 15.2l-1 1"] },
  games: { tile: "#8a5a3e", draw: ["M9 7h6a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z", "dot:9.9,9.9,1", "dot:12,12,1", "dot:14.1,14.1,1"] },
  terminal: { tile: "#30363f", draw: ["M8 9.5l2.5 2.5L8 14.5", "M12.5 15h3.5"] },
  settings: { tile: "#59606c", draw: ["M7 9.5h10", "M7 14.5h10", "ring:10,9.5,1.7", "ring:14,14.5,1.7"] },
  cafe: { tile: "#b58a55", draw: ["M7.5 10.5h8V14a3.5 3.5 0 0 1-3.5 3.5h-1A3.5 3.5 0 0 1 7.5 14z", "M15.5 11.5h.8a1.5 1.5 0 0 1 0 3h-.8", "M10 6.5V8", "M13 6.5V8"] },
};

const FOLDER = `<path d="M3 7a2 2 0 0 1 2-2h4.2l2 2H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="#c99a52"/><path d="M3 10a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="#e0b56a"/>`;
const BLANK: Art = { tile: "#59606c", draw: [] };

function svg(id: string) {
  if (id === "folder") return FOLDER;
  const a = ART[id] ?? BLANK;
  const parts = a.draw.map((d) => {
    const [kind, args] = d.split(":");
    if (args === undefined) return `<path d="${d}"/>`;
    const [x, y, r] = args.split(",");
    return kind === "dot" ? `<circle cx="${x}" cy="${y}" r="${r}" fill="${LINE}" stroke="none"/>` : `<circle cx="${x}" cy="${y}" r="${r}" fill="${a.tile}"/>`;
  });
  return `<rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="${a.tile}"/><rect x="1.5" y="1.5" width="21" height="10.5" rx="6" fill="#fff" opacity=".07"/><g fill="none" stroke="${LINE}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${parts.join("")}</g>`;
}

const CURSORS: Record<string, string[]> = {
  "cur-pixel": [
    "k",
    "kk",
    "kwk",
    "kwwk",
    "kwwwk",
    "kwwwwk",
    "kwwwwwk",
    "kwwwwkkk",
    "kwkwwk",
    "kk.kwwk",
    "k...kwk",
    ".....kk",
  ],
  "cur-pencil": [
    "kk",
    "kmkk",
    ".kyyk",
    ".kyyyk",
    "..kyyyk",
    "...kyyyk",
    "....kyyyk",
    ".....kyyrk",
    "......kkrrk",
    ".......krrk",
    "........kk",
  ],
  "cur-paw": [
    ".kk..kk",
    "kcck.kcck",
    "kcck.kcck",
    ".kk..kk",
    "kk.kk.kk",
    "kcckkkcck",
    ".kcccccck",
    ".kcccccck",
    "..kcccck",
    "...kkkk",
  ],
};
const INK: Record<string, string> = { k: "#1a1a22", w: "#f2ead8", y: "#f2c14e", r: "#d9534f", c: "#c9a36a", m: "#d9d2c6" };

const cache = new Map<string, string>();

function pixels(rows: string[]) {
  const c = document.createElement("canvas");
  c.width = c.height = 16;
  const g = c.getContext("2d")!;
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const fill = INK[ch];
      if (!fill || x > 15 || y > 15) return;
      g.fillStyle = fill;
      g.fillRect(x, y, 1, 1);
    }),
  );
  return c.toDataURL();
}

// a data url for the icon (a plain tile if there isn't one by that name)
export function icon(id: string): string {
  if (id.startsWith("folder:")) id = "folder";
  const hit = cache.get(id);
  if (hit) return hit;
  const url = CURSORS[id] ? pixels(CURSORS[id]) : `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="48" height="48">${svg(id)}</svg>`)}`;
  cache.set(id, url);
  return url;
}
