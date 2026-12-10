// names over people's heads, so it's easy to tell who's who. they follow each
// head every frame (like chat bubbles) and can be switched off.

type Pos = { x: number; y: number } | null;
type Options = {
  layer: HTMLElement;
  headAt: (id: number) => Pos;
  // everyone else in the room right now, with their names and titles
  people: () => Iterable<[number, string, string | null]>;
};

const STORE = "sukepuyagi.names";

export function createNameTags({ layer, headAt, people }: Options) {
  const tags = new Map<number, HTMLElement>();
  let on = localStorage.getItem(STORE) !== "off";
  let raf = 0;

  const place = () => {
    raf = requestAnimationFrame(place);
    const seen = new Set<number>();
    if (on)
      for (const [id, name, title] of people()) {
        seen.add(id);
        let el = tags.get(id);
        if (!el) {
          el = document.createElement("span");
          el.className = "nametag";
          layer.append(el);
          tags.set(id, el);
        }
        const key = `${name}\n${title ?? ""}`;
        if (el.dataset.key !== key) {
          el.dataset.key = key;
          el.textContent = name;
          if (title) {
            const t = document.createElement("small");
            t.textContent = title;
            el.append(t);
          }
        }
        const at = headAt(id);
        el.hidden = !at;
        if (at) el.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px) translate(-50%, -100%)`;
      }
    for (const [id, el] of tags)
      if (!seen.has(id)) {
        el.remove();
        tags.delete(id);
      }
  };
  raf = requestAnimationFrame(place);

  return {
    get on() {
      return on;
    },
    set(show: boolean) {
      on = show;
      localStorage.setItem(STORE, show ? "on" : "off");
    },
    dispose() {
      cancelAnimationFrame(raf);
    },
  };
}
