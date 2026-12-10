// the calculator's arithmetic: a tiny parser for + − × ÷, % (of 100),
// brackets, decimals and a leading minus. no eval, nothing but numbers.
// returns null for anything that isn't a sum. no imports, so node tests it.

export function evaluate(src: string): number | null {
  const s = src.replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/\s+/g, "");
  if (!s || s.length > 200 || /[^0-9.+\-*/%()]/.test(s)) return null;
  let i = 0;
  const peek = () => s[i];
  const expr = (): number => {
    let v = term();
    while (peek() === "+" || peek() === "-") {
      const op = s[i++];
      const r = term();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };
  const term = (): number => {
    let v = factor();
    while (peek() === "*" || peek() === "/") {
      const op = s[i++];
      const r = factor();
      v = op === "*" ? v * r : v / r;
    }
    return v;
  };
  const factor = (): number => {
    if (peek() === "-") {
      i++;
      return -factor();
    }
    if (peek() === "+") {
      i++;
      return factor();
    }
    let v: number;
    if (peek() === "(") {
      i++;
      v = expr();
      if (s[i++] !== ")") throw new Error("bracket");
    } else {
      const m = /^\d+\.\d*|^\.\d+|^\d+/.exec(s.slice(i));
      if (!m) throw new Error("number");
      i += m[0].length;
      v = Number(m[0]);
    }
    while (peek() === "%") {
      i++;
      v = v / 100;
    }
    return v;
  };
  try {
    const v = expr();
    if (i !== s.length || !Number.isFinite(v)) return null;
    // float dust: 0.1 + 0.2 shows as 0.3
    return Number.parseFloat(v.toPrecision(12));
  } catch {
    return null;
  }
}

export const show = (v: number) => (Math.abs(v) >= 1e12 || (v !== 0 && Math.abs(v) < 1e-9) ? v.toExponential(6) : String(v));
