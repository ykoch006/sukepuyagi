// what the café's loop should draw at right now, from the graphics settings.
// no imports, so node can test it as it is. Infinity: every display refresh.
// low power caps everything.

type Rates = { fps: string; bgFps: string; fullFps: string; lowPower: boolean };

export function frameRates(s: Rates, laptopFull: boolean) {
  const n = (v: string) => (v === "max" ? Infinity : Number(v));
  let focused = n(s.fps);
  let background = n(s.bgFps);
  if (s.lowPower) {
    focused = Math.min(focused, 30);
    background = Math.min(background, 2);
  }
  if (laptopFull && (s.lowPower || s.fullFps !== "same")) focused = Math.min(focused, s.lowPower ? 5 : n(s.fullFps));
  return { focused, background };
}
