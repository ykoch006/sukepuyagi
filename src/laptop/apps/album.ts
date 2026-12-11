// album: what you've shot with the camcorder. thumbnails, newest first; open
// one to watch or look at it, rename it, save it to your computer or throw it
// away. it all lives in this browser only (indexeddb), never on the server.

import { clipMedia, deleteClip, extOf, listClips, onAlbum, renameClip, type Clip } from "../../camcorder/album";
import { button, careful, el, input } from "./ui";

const when = (t: number) => new Date(t).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const mins = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const size = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} mb` : `${Math.max(1, Math.round(b / 1e3))} kb`);
const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, "-").trim() || "clip";

export function mountAlbum(body: HTMLElement) {
  body.classList.add("albumApp");
  const grid = el("ul", "albumGrid");
  const view = el("div", "albumView");
  view.hidden = true;
  body.append(grid, view);
  // object urls handed out for thumbnails and the open clip; all let go on repaint and close
  let urls: string[] = [];
  let viewUrl: string | null = null;
  const url = (b: Blob) => {
    const u = URL.createObjectURL(b);
    urls.push(u);
    return u;
  };
  let open: string | null = null;

  async function paint() {
    let clips: Clip[];
    try {
      clips = await listClips();
    } catch {
      grid.replaceChildren(el("li", "appEmpty", "this browser won't keep an album (private browsing, perhaps)."));
      return;
    }
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls = [];
    if (!clips.length) {
      grid.replaceChildren(el("li", "appEmpty", "nothing yet. pick up the camcorder (c) and press p for a photo or r to record."));
      return;
    }
    grid.replaceChildren(
      ...clips.map((c) => {
        const li = el("li", "albumItem");
        const b = button("albumThumb", "", () => void show(c));
        b.setAttribute("aria-label", `open ${c.name}`);
        const img = el("img");
        img.alt = "";
        img.src = url(c.thumb);
        b.append(img);
        if (c.kind === "video") b.append(el("span", "albumDur", mins(c.duration)));
        li.append(b, el("span", "albumName", c.name), el("span", "albumMeta", `${when(c.created)} · ${c.place}`));
        return li;
      }),
    );
    if (open && !clips.some((c) => c.id === open)) close();
  }

  function close() {
    open = null;
    view.hidden = true;
    grid.hidden = false;
    view.querySelector("video")?.pause();
    view.replaceChildren();
    if (viewUrl) URL.revokeObjectURL(viewUrl);
    viewUrl = null;
  }

  async function show(c: Clip) {
    const media = await clipMedia(c.id);
    if (!media) return;
    close();
    open = c.id;
    viewUrl = URL.createObjectURL(media);
    const shown = c.kind === "video" ? Object.assign(el("video", "albumMedia"), { controls: true, playsInline: true, src: viewUrl }) : Object.assign(el("img", "albumMedia"), { src: viewUrl, alt: c.name });
    const name = input("appField", { value: c.name, maxLength: 60 });
    name.setAttribute("aria-label", "name");
    const rename = () => name.value.trim() && name.value.trim() !== c.name && void renameClip(c.id, name.value).then(() => (c.name = name.value.trim()));
    name.addEventListener("change", rename);
    name.addEventListener("keydown", (e) => e.key === "Enter" && name.blur());
    const save = button("appBtn", "download", () => {
      const a = el("a");
      a.href = viewUrl!;
      a.download = `${safeName(c.name)}.${extOf(c.mime)}`;
      a.click();
    });
    const bin = careful("delete", () => void deleteClip(c.id).then(close));
    const back = button("appBtn", "back", close);
    const bar = el("div", "albumBar");
    bar.append(back, name, save, bin);
    const meta = el("p", "albumMeta", `${c.kind === "video" ? `${mins(c.duration)} of tape` : "a still"} · ${when(c.created)} · ${c.place} · ${size(c.size)}`);
    view.replaceChildren(bar, shown, meta);
    grid.hidden = true;
    view.hidden = false;
  }

  // the window keeps its body when closed, so this lives as long as the laptop
  onAlbum(() => void paint());
  void paint();
}
