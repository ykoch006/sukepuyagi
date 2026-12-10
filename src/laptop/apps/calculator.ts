// a calculator: buttons or the keyboard, and the last sums you did.

import { evaluate, show } from "./calc";
import { button, el, statusLine, str, type AppCtx } from "./ui";

type History = { lines: { sum: string; out: string }[] };
const HISTORY_ID = "calc-history";
const KEEP = 30;

const cleanHistory = (r: any): History | null =>
  r && Array.isArray(r.lines) ? { lines: r.lines.slice(0, KEEP).filter((l: any) => l && typeof l === "object").map((l: any) => ({ sum: str(l.sum, 200), out: str(l.out, 40) })) } : null;

const KEYS = ["C", "(", ")", "÷", "7", "8", "9", "×", "4", "5", "6", "−", "1", "2", "3", "+", "%", "0", ".", "="];

export function mountCalculator(body: HTMLElement, { vault }: AppCtx) {
  const history = vault.collection<History>("calc", cleanHistory);
  body.classList.add("calcApp");
  body.tabIndex = 0;
  const screen = el("div", "calcScreen");
  const sum = el("div", "calcSum");
  const out = el("output", "calcOut", "0");
  out.setAttribute("aria-live", "polite");
  screen.append(sum, out);
  const keys = el("div", "calcKeys");
  const past = el("ol", "calcHistory");
  const side = el("div", "calcSide");
  side.append(el("h3", "appAside", "lately"), past, button("appBtn", "clear", () => history.remove(HISTORY_ID)));
  const wrap = el("div", "calcBody");
  const left = el("div");
  left.append(screen, keys);
  wrap.append(left, side);
  body.append(wrap, statusLine(vault));

  let expr = "";
  let fresh = false;
  const paint = () => {
    sum.textContent = expr || " ";
    const v = evaluate(expr);
    if (v !== null && expr) out.textContent = show(v);
    else if (!expr) out.textContent = "0";
  };
  const press = (k: string) => {
    if (k === "C") expr = "";
    else if (k === "⌫") expr = expr.slice(0, -1);
    else if (k === "=") {
      const v = evaluate(expr);
      if (v === null) {
        out.textContent = "can't work that out";
        return;
      }
      const lines = [{ sum: expr, out: show(v) }, ...(history.get(HISTORY_ID)?.lines ?? [])].slice(0, KEEP);
      history.put({ lines }, HISTORY_ID);
      expr = show(v);
      fresh = true;
      paint();
      return;
    } else {
      // a number straight after a result starts a new sum; an operator carries on
      if (fresh && /[0-9.(]/.test(k)) expr = "";
      if (expr.length < 120) expr += k;
    }
    fresh = false;
    paint();
  };
  for (const k of KEYS) {
    const b = button("calcKey", k, () => press(k));
    b.dataset.k = k;
    keys.append(b);
  }
  keys.append(Object.assign(button("calcKey", "⌫", () => press("⌫")), { title: "backspace" }));
  const MAP: Record<string, string> = { "*": "×", x: "×", "/": "÷", "-": "−", Enter: "=", "=": "=", Backspace: "⌫", Escape: "C", Delete: "C", c: "C" };
  body.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const k = MAP[e.key] ?? (/^[0-9.+()%]$/.test(e.key) ? e.key : null);
    if (!k) return;
    e.preventDefault();
    // esc here clears, rather than closing the laptop
    e.stopPropagation();
    press(k);
  });
  const paintHistory = () => {
    const lines = history.get(HISTORY_ID)?.lines ?? [];
    past.replaceChildren(
      ...lines.map((l) => {
        const li = el("li");
        li.append(
          button("linkish", `${l.sum} = ${l.out}`, () => {
            expr = l.out;
            fresh = true;
            paint();
          }),
        );
        return li;
      }),
    );
    if (!lines.length) past.append(el("li", "appEmpty", "nothing yet"));
  };
  history.onChange(paintHistory);
  paintHistory();
  paint();
}
