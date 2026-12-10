// a small markdown for the notes app's preview: headings, lists, quotes, code,
// bold, italics, inline code and links. parse makes a plain tree (tested in
// node); render turns it into elements with textContent, so nothing in a note
// is ever read as html. links only open http and https pages, in a new tab.

export type Inline = { t: "text" | "b" | "i" | "code"; s: string } | { t: "a"; s: string; href: string };
export type Block =
  | { t: "h"; level: number; parts: Inline[] }
  | { t: "p"; parts: Inline[] }
  | { t: "quote"; parts: Inline[] }
  | { t: "ul" | "ol"; items: Inline[][] }
  | { t: "pre"; s: string }
  | { t: "hr" };

export function safeHref(href: string): string | null {
  try {
    const u = new URL(href);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

export function inline(src: string): Inline[] {
  const out: Inline[] = [];
  let text = "";
  const push = (p: Inline) => {
    if (text) out.push({ t: "text", s: text });
    text = "";
    out.push(p);
  };
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    let m: RegExpMatchArray | null;
    if ((m = rest.match(/^`([^`]+)`/))) push({ t: "code", s: m[1] });
    else if ((m = rest.match(/^\*\*(.+?)\*\*/))) push({ t: "b", s: m[1] });
    else if ((m = rest.match(/^\*([^*\s][^*]*?)\*/)) || (m = rest.match(/^_([^_\s][^_]*?)_/))) push({ t: "i", s: m[1] });
    else if ((m = rest.match(/^\[([^\]]+)\]\(([^)\s]+)\)/))) {
      const href = safeHref(m[2]);
      if (href) push({ t: "a", s: m[1], href });
      else {
        text += m[0];
      }
    } else {
      text += src[i];
      i++;
      continue;
    }
    i += m[0].length;
  }
  if (text) out.push({ t: "text", s: text });
  return out;
}

export function parse(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let para: string[] = [];
  const endPara = () => {
    if (para.length) out.push({ t: "p", parts: inline(para.join(" ")) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m: RegExpMatchArray | null;
    if (/^```/.test(line)) {
      endPara();
      const code: string[] = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]); i++) code.push(lines[i]);
      out.push({ t: "pre", s: code.join("\n") });
    } else if ((m = line.match(/^(#{1,3})\s+(.*)$/))) {
      endPara();
      out.push({ t: "h", level: m[1].length, parts: inline(m[2]) });
    } else if (/^(\*\s*\*\s*\*|-\s*-\s*-)[\s*-]*$/.test(line)) {
      endPara();
      out.push({ t: "hr" });
    } else if ((m = line.match(/^>\s?(.*)$/))) {
      endPara();
      out.push({ t: "quote", parts: inline(m[1]) });
    } else if ((m = line.match(/^\s*([-*]|\d+[.)])\s+(.*)$/))) {
      endPara();
      const kind = /\d/.test(m[1]) ? "ol" : "ul";
      const items: Inline[][] = [inline(m[2])];
      while (i + 1 < lines.length) {
        const n = lines[i + 1].match(/^\s*([-*]|\d+[.)])\s+(.*)$/);
        if (!n || (/\d/.test(n[1]) ? "ol" : "ul") !== kind) break;
        items.push(inline(n[2]));
        i++;
      }
      out.push({ t: kind, items });
    } else if (!line.trim()) endPara();
    else para.push(line.trim());
  }
  endPara();
  return out;
}

const inlines = (parts: Inline[]) =>
  parts.map((p) => {
    if (p.t === "text") return document.createTextNode(p.s);
    const tag = p.t === "a" ? "a" : p.t === "b" ? "strong" : p.t === "i" ? "em" : "code";
    const e = document.createElement(tag);
    e.textContent = p.s;
    if (p.t === "a") {
      (e as HTMLAnchorElement).href = p.href;
      (e as HTMLAnchorElement).target = "_blank";
      (e as HTMLAnchorElement).rel = "noopener noreferrer";
    }
    return e;
  });

export function render(blocks: Block[]): DocumentFragment {
  const f = document.createDocumentFragment();
  for (const b of blocks) {
    let e: HTMLElement;
    if (b.t === "h") (e = document.createElement(`h${b.level + 2}`)).append(...inlines(b.parts));
    else if (b.t === "p") (e = document.createElement("p")).append(...inlines(b.parts));
    else if (b.t === "quote") (e = document.createElement("blockquote")).append(...inlines(b.parts));
    else if (b.t === "pre") {
      e = document.createElement("pre");
      e.textContent = b.s;
    } else if (b.t === "hr") e = document.createElement("hr");
    else {
      e = document.createElement(b.t);
      for (const it of b.items) {
        const li = document.createElement("li");
        li.append(...inlines(it));
        e.append(li);
      }
    }
    f.append(e);
  }
  return f;
}
