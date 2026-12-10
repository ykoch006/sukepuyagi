// the laptop's pixel icons: 16 by 16, drawn once from these little grids into
// images, shown at double size with crisp edges. nothing to download.

const INK: Record<string, string> = {
  k: "#1a1a22",
  w: "#f2ead8",
  y: "#f2c14e",
  r: "#d9534f",
  g: "#3f7a5a",
  l: "#7fbf6a",
  b: "#2c5a8a",
  a: "#7fd3a0",
  s: "#9a9a9a",
  c: "#c9a36a",
  m: "#d9d2c6",
};

const ICONS: Record<string, string[]> = {
  music: [
    "",
    "......kkkkkkkkk",
    "......kyyyyyyyk",
    "......kkkkkkkkk",
    "......k.......k",
    "......k.......k",
    "......k.......k",
    "......k.......k",
    "......k.......k",
    "...kkkk....kkkk",
    "..kyyyk...kyyyk",
    "..kyyyk...kyyyk",
    "...kkk.....kkk",
  ],
  timer: [
    ".......gg",
    ".....gllllg",
    "....rrglrgrr",
    "...rrrrrrrrrr",
    "..rrrwwrrrrrrr",
    "..rrwwrrrrrrrr",
    ".rrrwrrrrrrrrrr",
    ".rrrrrrrrrrrrrr",
    ".rrrrrrrrrrrrrr",
    ".rrrrrrrrrrrrrr",
    "..rrrrrrrrrrrr",
    "..rrrrrrrrrrrr",
    "...rrrrrrrrrr",
    "....rrrrrrrr",
    "......rrrr",
  ],
  look: [
    "",
    "....kkkkkkk",
    "...kwwwwwwwkk",
    "..kwrrwwbbwwwk",
    ".kwwrrwwbbwwwwk",
    ".kwwwwwwwwwwwwk",
    ".kwggwwwkkkwwwk",
    ".kwggwwk...kwwk",
    ".kwwwwwk...kwwk",
    ".kwyywwwkkkwwwk",
    ".kwyywwwwwwwwk",
    "..kwwwwwwwwwk",
    "...kkwwwwwkk",
    ".....kkkkk",
  ],
  games: [
    "",
    ".kkkkkkk",
    ".kwwwwwk",
    ".kwkwwwk",
    ".kwwwwwk.kkkkkkk",
    ".kwwwkwk.kwwwwwk",
    ".kwwwwwk.kwkwkwk",
    ".kkkkkkk.kwwwwwk",
    ".........kwwwwwk",
    ".........kwkwkwk",
    ".........kwwwwwk",
    ".........kkkkkkk",
  ],
  settings: [
    "",
    "..k....k....k",
    "..k....k....k",
    ".kkk...k....k",
    ".kak...k...kkk",
    ".kkk...k...kak",
    "..k...kkk..kkk",
    "..k...kak...k",
    "..k...kkk...k",
    "..k....k....k",
    "..k....k....k",
    "..k....k....k",
  ],
  cafe: [
    "",
    "....m..m",
    ".....m..m",
    "....m..m",
    "",
    "..kkkkkkkkk",
    "..kcccccccckkk",
    "..kcccccccck.k",
    "..kcccccccck.k",
    "..kcccccccckkk",
    "...kcccccck",
    "....kkkkkk",
    "..kkkkkkkkkk",
  ],
};

const cache = new Map<string, string>();

// a data url for the icon (a plain square if there isn't one by that name)
export function icon(id: string): string {
  const hit = cache.get(id);
  if (hit) return hit;
  const rows = ICONS[id] ?? ["", ".kkkkkkkkkkkkkk", ...Array(12).fill(".kwwwwwwwwwwwwk"), ".kkkkkkkkkkkkkk"];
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
  const url = c.toDataURL();
  cache.set(id, url);
  return url;
}
