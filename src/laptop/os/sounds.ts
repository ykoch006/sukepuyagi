// the laptop's own small sounds: a soft tick when a window opens, a lower one
// when it closes or tucks away, and a short two-note chime when the lid comes
// up. synthesised, quiet, and off unless you turn them on in settings.

export type Sfx = "open" | "close" | "min" | "boot";

export function createSfx(ctx: () => AudioContext | null, enabled: () => boolean) {
  const tone = (c: AudioContext, at: number, freq: number, len: number, level: number, type: OscillatorType = "triangle") => {
    const g = c.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(level, at + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    g.connect(c.destination);
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.connect(g);
    o.start(at);
    o.stop(at + len + 0.02);
    // let go of the nodes once it's done
    o.onended = () => g.disconnect();
  };
  return (what: Sfx) => {
    const c = ctx();
    if (!c || !enabled() || c.state !== "running") return;
    const t = c.currentTime;
    if (what === "open") tone(c, t, 1320, 0.06, 0.035);
    else if (what === "close") tone(c, t, 660, 0.07, 0.03);
    else if (what === "min") tone(c, t, 880, 0.05, 0.025);
    else {
      tone(c, t, 523.3, 0.5, 0.04, "sine");
      tone(c, t + 0.12, 784, 0.7, 0.035, "sine");
    }
  };
}
