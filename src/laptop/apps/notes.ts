// notes: a list down the side (search, folders), the note on the right. saves
// as you type. a preview reads it as markdown; export gives a .txt or .md.

import { parse, render } from "./markdown";
import { button, careful, download, el, fileName, input, statusLine, str, when, type AppCtx } from "./ui";

export type Note = { title: string; text: string; folder: string };
const TEXT_MAX = 30_000;

export const cleanNote = (r: any): Note | null => (r && typeof r === "object" ? { title: str(r.title, 120), text: str(r.text, TEXT_MAX), folder: str(r.folder, 40) } : null);

export function mountNotes(body: HTMLElement, { vault }: AppCtx) {
  const notes = vault.collection<Note>("note", cleanNote);
  body.classList.add("notesApp", "split");

  const side = el("div", "splitSide");
  const find = input("appField", { type: "search", placeholder: "search notes", maxLength: 80 });
  find.setAttribute("aria-label", "search notes");
  const folders = el("select", "appField");
  folders.setAttribute("aria-label", "folder");
  const list = el("ul", "appList");
  const add = button("appBtn", "new note", () => {
    const n = notes.put({ title: "", text: "", folder: folders.value && folders.value !== "*" ? folders.value : "" });
    if (n) open(n.id, true);
  });
  side.append(add, find, folders, list);

  const main = el("div", "splitMain");
  const title = input("appField noteTitle", { placeholder: "title", maxLength: 120 });
  title.setAttribute("aria-label", "title");
  const folder = input("appField noteFolder", { placeholder: "folder", maxLength: 40 });
  folder.setAttribute("aria-label", "folder");
  const known = el("datalist");
  known.id = "noteFolders";
  folder.setAttribute("list", known.id);
  const text = el("textarea", "appField noteText");
  text.maxLength = TEXT_MAX;
  text.placeholder = "write here. # headings, - lists, **bold**, *italics*, [links](https://…)";
  text.setAttribute("aria-label", "note");
  const preview = el("div", "notePreview");
  preview.hidden = true;
  const note = el("p", "appNote");
  const looking = button("appBtn", "preview", () => {
    preview.hidden = !preview.hidden;
    text.hidden = !preview.hidden;
    looking.textContent = preview.hidden ? "preview" : "edit";
    looking.setAttribute("aria-pressed", String(!preview.hidden));
    paintPreview();
  });
  const tools = el("div", "appTools");
  tools.append(
    looking,
    button("appBtn", ".txt", () => exportAs("txt")),
    button("appBtn", ".md", () => exportAs("md")),
    careful("delete", () => {
      if (!current) return;
      notes.remove(current);
      current = null;
      paint();
    }),
  );
  const empty = el("p", "appEmpty", "no note open. make a new one, or pick one from the list.");
  const editor = el("div", "noteEditor");
  const head = el("div", "noteHead");
  head.append(title, folder);
  editor.append(head, tools, text, preview, note);
  main.append(empty, editor, known);
  body.append(side, main, statusLine(vault));

  let current: string | null = null;
  let saveAt = 0;

  const save = () => {
    clearTimeout(saveAt);
    if (!current) return;
    const n = notes.put({ title: title.value.trim(), text: text.value, folder: folder.value.trim() }, current);
    note.textContent = n ? "" : "this note is too long to keep. try splitting it in two";
    paintList();
  };
  const soon = () => {
    clearTimeout(saveAt);
    saveAt = window.setTimeout(save, 600);
  };
  for (const f of [title, folder, text]) {
    f.addEventListener("input", soon);
    f.addEventListener("blur", save);
  }

  const paintPreview = () => {
    if (!preview.hidden) preview.replaceChildren(render(parse(text.value)));
  };
  const exportAs = (ext: "txt" | "md") => {
    if (!current) return;
    save();
    const t = title.value.trim() || "untitled";
    download(`${fileName(t)}.${ext}`, ext === "md" ? `# ${t}\n\n${text.value}` : `${t}\n\n${text.value}`, ext === "md" ? "text/markdown" : "text/plain");
  };

  function open(id: string, focus = false) {
    if (current && current !== id) save();
    current = id;
    fill();
    paintList();
    if (focus) title.focus();
  }
  // the open note, from the collection (it may have changed on another device)
  function fill() {
    const n = current ? notes.get(current) : undefined;
    if (current && !n) current = null;
    empty.hidden = !!n;
    editor.hidden = !n;
    if (!n) return;
    title.value = n.title;
    folder.value = n.folder;
    text.value = n.text;
    note.textContent = "";
    paintPreview();
  }

  const paintFolders = (all: Note[]) => {
    const names = [...new Set(all.map((n) => n.folder).filter(Boolean))].sort();
    const was = folders.value || "*";
    folders.replaceChildren(
      Object.assign(el("option", "", "all folders"), { value: "*" }),
      Object.assign(el("option", "", "no folder"), { value: "" }),
      ...names.map((f) => Object.assign(el("option", "", f), { value: f })),
    );
    folders.value = ["*", "", ...names].includes(was) ? was : "*";
    known.replaceChildren(...names.map((f) => Object.assign(el("option"), { value: f })));
  };
  function paintList() {
    const all = notes.all();
    paintFolders(all);
    const q = find.value.trim().toLowerCase();
    const f = folders.value;
    const shown = all
      .filter((n) => f === "*" || n.folder === f)
      .filter((n) => !q || n.title.toLowerCase().includes(q) || n.text.toLowerCase().includes(q))
      .sort((a, b) => b.at - a.at);
    list.replaceChildren(
      ...shown.map((n) => {
        const li = el("li");
        const b = button("appItem", "", () => open(n.id));
        b.setAttribute("aria-current", String(n.id === current));
        b.append(el("span", "appItemTitle", n.title || n.text.split("\n")[0].slice(0, 40) || "untitled"), el("span", "appItemMeta", [n.folder, when(n.at)].filter(Boolean).join(" · ")));
        li.append(b);
        return li;
      }),
    );
    if (!shown.length) list.append(el("li", "appEmpty", q ? "nothing matches" : "no notes yet"));
  }
  const paint = () => {
    fill();
    paintList();
  };
  find.addEventListener("input", paintList);
  folders.addEventListener("change", paintList);
  // changes from elsewhere: leave the note alone while you're typing in it
  notes.onChange(() => {
    if (current && body.contains(document.activeElement) && editor.contains(document.activeElement)) paintList();
    else paint();
  });
  paint();
  return {
    take(id: string) {
      if (!notes.get(id)) return;
      // the folder filter might hide it
      folders.value = "*";
      find.value = "";
      open(id);
    },
  };
}
