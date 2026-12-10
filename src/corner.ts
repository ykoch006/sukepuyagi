// the shared things people make: sticky notes on the pegboard, a notebook on
// every table to draw in together, and the shelf of records played lately.
// the panels live here; the 3D surfaces are painted with cafe/boards.ts.

import type { Note, Played, Stroke } from "./net";
import type { Surface } from "./cafe/room";
import { INK, NOTE_COLORS, PAGE_H, PAGE_W, drawStroke, paintBoard, paintPage, paintShelf } from "./cafe/boards";

type Net = {
  readonly online: boolean;
  readonly id: number | null;
  note: (text: string, color: number, pin: boolean) => void;
  unnote: (id: number) => void;
  ink: (stroke: Stroke) => void;
  wipe: () => void;
};
type Options = {
  net: Net;
  // the room's painted surfaces, once the café is up
  surfaces: () => { notebooks: Map<string, Surface>; pegboard: Surface; shelf: Surface } | null;
  // by the pegboard? at a table with a notebook (its name)?
  nearBoard: () => boolean;
  table: () => string | null;
  // put a song that played before back in the queue
  replay: (p: Played) => void;
  myName: () => string;
  note: (text: string) => void;
};

const $ = <T extends Element>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;

export function createCorner(o: Options) {
  const notesBtn = $<HTMLButtonElement>('[data-action="notes"]');
  const recordsBtn = $<HTMLButtonElement>('[data-action="records"]');
  const bookBtn = $<HTMLButtonElement>('[data-action="notebook"]');
  const notesPanel = $<HTMLElement>(".sheet.notes");
  const recordsPanel = $<HTMLElement>(".sheet.records");
  const bookPanel = $<HTMLElement>(".sheet.notebook");
  const panels: [HTMLElement, HTMLButtonElement][] = [
    [notesPanel, notesBtn],
    [recordsPanel, recordsBtn],
    [bookPanel, bookBtn],
  ];
  const open = (which: HTMLElement | null) => {
    for (const [p, b] of panels) {
      const on = p === which;
      p.dataset.open = String(on);
      b.setAttribute("aria-expanded", String(on));
    }
    if (which === notesPanel) paintNotesList();
    if (which === recordsPanel) paintRecords();
    if (which === bookPanel) paintBook();
  };
  const isOpen = (p: HTMLElement) => p.dataset.open === "true";
  for (const [p, b] of panels) {
    b.addEventListener("click", () => open(isOpen(p) ? null : p));
    $<HTMLButtonElement>("[data-close]", p).addEventListener("click", () => open(null));
  }
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") open(null);
  });

  // ── state, mirrored from the server (or kept here when on your own) ──
  let notes: Note[] = [];
  const pages = new Map<string, Stroke[]>();
  let played: Played[] = [];
  let localNote = 1;

  const repaintTable = (table: string) => {
    const s = o.surfaces()?.notebooks.get(table);
    if (!s) return;
    paintPage(s.canvas, pages.get(table) ?? []);
    s.texture.needsUpdate = true;
  };
  const repaintBoard = () => {
    const s = o.surfaces();
    if (!s) return;
    paintBoard(s.pegboard.canvas, notes);
    s.pegboard.texture.needsUpdate = true;
  };
  const repaintShelf = () => {
    const s = o.surfaces();
    if (!s) return;
    paintShelf(s.shelf.canvas, played);
    s.shelf.texture.needsUpdate = true;
  };
  const repaintAll = () => {
    const s = o.surfaces();
    if (!s) return;
    for (const t of s.notebooks.keys()) repaintTable(t);
    repaintBoard();
    repaintShelf();
  };

  // ── notes ──
  const noteList = $<HTMLUListElement>(".noteList");
  const noteForm = $<HTMLFormElement>(".noteForm");
  const noteText = $<HTMLTextAreaElement>("textarea", noteForm);
  const notePin = $<HTMLInputElement>(".notePin input", noteForm);
  const notePinRow = $<HTMLElement>(".notePin", noteForm);
  const noteColors = $<HTMLElement>(".noteColors", noteForm);
  const noteMsg = $<HTMLElement>(".menuNote", notesPanel);
  let color = 0;
  NOTE_COLORS.forEach((c, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.style.background = c;
    b.title = "note colour";
    b.addEventListener("click", () => {
      color = i;
      paintSwatches();
    });
    noteColors.append(b);
  });
  const paintSwatches = () => noteColors.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(i === color)));
  paintSwatches();
  const paintNotesList = () => {
    noteList.replaceChildren();
    const mine = o.net.online ? o.net.id : 0;
    for (const n of [...notes].reverse()) {
      const li = document.createElement("li");
      li.style.borderLeftColor = NOTE_COLORS[n.color] ?? NOTE_COLORS[0];
      if (n.ink?.length) {
        const c = document.createElement("canvas");
        c.width = 128;
        c.height = 96;
        paintPage(c, n.ink);
        li.append(c);
      }
      const t = document.createElement("span");
      t.textContent = n.text;
      const by = document.createElement("small");
      by.textContent = `— ${n.by}`;
      li.append(t, by);
      if (n.mine === mine) {
        const del = document.createElement("button");
        del.type = "button";
        del.textContent = "take down";
        del.addEventListener("click", () => {
          if (o.net.online) o.net.unnote(n.id);
          else {
            notes = notes.filter((x) => x.id !== n.id);
            repaintBoard();
            paintNotesList();
          }
        });
        li.append(del);
      }
      noteList.append(li);
    }
    if (!notes.length) noteList.innerHTML = "<li class=\"empty\">nothing up yet.</li>";
    const t = o.table();
    notePinRow.hidden = !t || !(pages.get(t)?.length);
  };
  noteForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = noteText.value.replace(/\s+/g, " ").trim().slice(0, 90);
    const table = o.table();
    const pin = notePin.checked && !!table && !!pages.get(table)?.length;
    if (!text && !pin) return;
    if (o.net.online) o.net.note(text, color, pin);
    else {
      notes.push({ id: localNote++, by: o.myName(), mine: 0, text, color, ink: pin ? pages.get(table!)!.slice(-300) : null, at: Date.now() });
      repaintBoard();
      paintNotesList();
    }
    noteText.value = "";
    notePin.checked = false;
    noteMsg.textContent = "it's up on the board.";
  });
  noteText.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      noteForm.requestSubmit();
    }
  });

  // ── records ──
  const recList = $<HTMLUListElement>(".recList");
  const paintRecords = () => {
    recList.replaceChildren();
    for (const p of played) {
      const li = document.createElement("li");
      const t = document.createElement("span");
      t.textContent = p.title;
      const by = document.createElement("small");
      const mins = Math.round((Date.now() - p.at) / 60000);
      by.textContent = `${p.by} · ${mins < 1 ? "just now" : mins < 60 ? `${mins}m ago` : `${Math.floor(mins / 60)}h ago`}`;
      const again = document.createElement("button");
      again.type = "button";
      again.textContent = "play again";
      again.addEventListener("click", () => o.replay(p));
      li.append(t, by, again);
      recList.append(li);
    }
    if (!played.length) recList.innerHTML = "<li class=\"empty\">nothing's played yet.</li>";
  };

  // ── the notebook at your table ──
  const book = $<HTMLCanvasElement>(".nbCanvas");
  const bookCtx = book.getContext("2d")!;
  const tools = $<HTMLElement>(".nbTools");
  const bookTitle = $<HTMLElement>(".menuHead span", bookPanel);
  let pen = 0;
  let width = 2;
  INK.forEach((c, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.pen = String(i);
    b.title = i === INK.length - 1 ? "eraser" : "pen";
    b.style.background = c;
    if (i === INK.length - 1) b.textContent = "⌫";
    b.addEventListener("click", () => {
      pen = i;
      if (i === INK.length - 1) width = 10;
      else if (width === 10) width = 2;
      paintTools();
    });
    tools.append(b);
  });
  for (const w of [1, 2, 4]) {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.width = String(w);
    b.textContent = ["fine", "pen", "marker"][[1, 2, 4].indexOf(w)];
    b.addEventListener("click", () => {
      width = w;
      if (pen === INK.length - 1) pen = 0;
      paintTools();
    });
    tools.append(b);
  }
  const paintTools = () => {
    tools.querySelectorAll<HTMLButtonElement>("[data-pen]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.pen) === pen)));
    tools.querySelectorAll<HTMLButtonElement>("[data-width]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.width) === width && pen !== INK.length - 1)));
  };
  paintTools();
  const paintBook = () => {
    const t = o.table();
    bookTitle.textContent = t ? `notebook · ${t}` : "notebook";
    paintPage(book, t ? (pages.get(t) ?? []) : []);
  };
  // drawing: points in page space, sent as a stroke when you lift (or every
  // 150 points while you keep going, so others see it come in)
  let drawing: Stroke | null = null;
  const toPage = (e: PointerEvent) => {
    const r = book.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * PAGE_W), Math.round(((e.clientY - r.top) / r.height) * PAGE_H)];
  };
  const scale = () => book.width / PAGE_W;
  const commit = (st: Stroke) => {
    const t = o.table();
    if (!t || st.p.length < 2) return;
    const page = pages.get(t) ?? [];
    page.push(st);
    pages.set(t, page);
    repaintTable(t);
    if (o.net.online) o.net.ink(st);
  };
  book.addEventListener("pointerdown", (e) => {
    if (!o.table()) return;
    book.setPointerCapture(e.pointerId);
    const [x, y] = toPage(e);
    drawing = { c: pen, w: width, p: [x, y] };
    drawStroke(bookCtx, drawing, scale());
  });
  book.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    const [x, y] = toPage(e);
    const p = drawing.p;
    const lx = p[p.length - 2];
    const ly = p[p.length - 1];
    if (Math.hypot(x - lx, y - ly) < 1.5) return;
    p.push(x, y);
    drawStroke(bookCtx, { ...drawing, p: [lx, ly, x, y] }, scale());
    if (p.length >= 300) {
      commit(drawing);
      drawing = { ...drawing, p: [x, y] };
    }
  });
  const lift = () => {
    if (!drawing) return;
    commit(drawing);
    drawing = null;
  };
  book.addEventListener("pointerup", lift);
  book.addEventListener("pointercancel", lift);
  $<HTMLButtonElement>("[data-nb=wipe]", bookPanel).addEventListener("click", () => {
    const t = o.table();
    if (!t) return;
    pages.set(t, []);
    repaintTable(t);
    paintBook();
    if (o.net.online) o.net.wipe();
  });
  $<HTMLButtonElement>("[data-nb=pin]", bookPanel).addEventListener("click", () => {
    const t = o.table();
    if (!t || !pages.get(t)?.length) return;
    open(notesPanel);
    notePin.checked = true;
    notePinRow.hidden = false;
    noteText.focus();
  });

  // buttons come and go with where you are
  const tick = () => {
    const near = o.nearBoard();
    notesBtn.hidden = !near && !isOpen(notesPanel);
    recordsBtn.hidden = !near && !isOpen(recordsPanel);
    const t = o.table();
    bookBtn.hidden = !t;
    if (!t && isOpen(bookPanel)) open(null);
  };
  const timer = window.setInterval(tick, 250);

  return {
    // the café's surfaces exist now (or again): paint everything
    ready: repaintAll,
    // clicked the pegboard or the shelf in the room
    show(which: "notes" | "records") {
      open(which === "notes" ? notesPanel : recordsPanel);
    },
    setNotes(list: Note[]) {
      notes = list;
      repaintBoard();
      if (isOpen(notesPanel)) paintNotesList();
    },
    setPages(all: Record<string, Stroke[]>) {
      pages.clear();
      for (const [t, s] of Object.entries(all)) pages.set(t, s);
      repaintAll();
      if (isOpen(bookPanel)) paintBook();
    },
    ink(table: string, st: Stroke) {
      const page = pages.get(table) ?? [];
      page.push(st);
      pages.set(table, page);
      repaintTable(table);
      if (isOpen(bookPanel) && o.table() === table) drawStroke(bookCtx, st, scale());
    },
    page(table: string, strokes: Stroke[]) {
      pages.set(table, strokes);
      repaintTable(table);
      if (isOpen(bookPanel) && o.table() === table) paintBook();
    },
    setPlayed(list: Played[]) {
      played = list;
      repaintShelf();
      if (isOpen(recordsPanel)) paintRecords();
    },
    // a seat change: the notebook panel shows the new table's page
    moved() {
      if (isOpen(bookPanel)) paintBook();
    },
    hush() {
      noteMsg.textContent = "you've got three notes up already. take one down first.";
    },
    dispose: () => clearInterval(timer),
  };
}
