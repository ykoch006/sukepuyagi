// ambient sound, all synthesised with web audio so nothing has to load:
// rain is filtered noise with drips on the glass, the café is a low murmur.
// each channel has its own toggle and volume.

export type Channel = "rain" | "cafe" | "music" | "whitenoise" | "brownnoise";
export type ChannelState = { on: boolean; volume: number };
export type Mix = Record<Channel, ChannelState> & { master: boolean };

const STORE = "sukepuyagi.mix";
const DEFAULT_MIX: Mix = { master: true, rain: { on: true, volume: 0.7 }, cafe: { on: true, volume: 0.45 }, music: { on: true, volume: 0.6 }, whitenoise: { on: false, volume: 0.3 }, brownnoise: { on: false, volume: 0.4 } };

export function loadMix(): Mix {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) return { ...structuredClone(DEFAULT_MIX), ...JSON.parse(raw) };
  } catch {}
  return structuredClone(DEFAULT_MIX);
}

function saveMix(mix: Mix) {
  try {
    localStorage.setItem(STORE, JSON.stringify(mix));
  } catch {}
}

export class Ambience {
  mix: Mix;
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private gains = {} as Record<Channel, GainNode>;
  private white!: AudioBuffer;
  private brown!: AudioBuffer;
  private timers: number[] = [];

  constructor(mix = loadMix()) {
    this.mix = mix;
  }

  // needs a user gesture before browsers will let it make a sound
  start() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.mix.master ? 1 : 0;
    this.master.connect(ctx.destination);

    const len = ctx.sampleRate * 4;
    this.white = ctx.createBuffer(2, len, ctx.sampleRate);
    this.brown = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const w = this.white.getChannelData(ch);
      const b = this.brown.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < len; i++) {
        w[i] = Math.random() * 2 - 1;
        last = (last + 0.02 * w[i]) / 1.02;
        b[i] = last * 3.5;
      }
    }

    for (const c of ["rain", "cafe", "music", "whitenoise", "brownnoise"] as Channel[]) {
      const g = ctx.createGain();
      g.gain.value = this.level(c);
      g.connect(this.master);
      this.gains[c] = g;
    }
    this.buildRain();
    this.buildCafe();
    this.buildNoise();
    this.onStart?.();
  }

  // plain noise to work to: white softened a little at the top, brown deep and round
  private buildNoise() {
    const ctx = this.ctx!;
    for (const [buf, c] of [[this.white, "whitenoise"], [this.brown, "brownnoise"]] as const) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const soft = ctx.createBiquadFilter();
      soft.type = "lowpass";
      soft.frequency.value = c === "whitenoise" ? 9000 : 1200;
      const g = ctx.createGain();
      g.gain.value = c === "whitenoise" ? 0.18 : 0.6;
      src.connect(soft).connect(g).connect(this.gains[c]);
      src.start();
    }
  }

  // away from the café (at home): its murmur goes quiet, the rest plays on
  hushCafe(on: boolean) {
    this.hushed = on;
    const ctx = this.ctx;
    if (ctx) this.gains.cafe.gain.setTargetAtTime(this.level("cafe"), ctx.currentTime, 0.3);
  }
  private hushed = false;

  // called once the audio is allowed to start (the first click or key)
  onStart: (() => void) | null = null;

  get context() {
    return this.ctx;
  }

  // where the café's speakers plug in
  get musicOut(): AudioNode | null {
    return this.ctx ? this.gains.music : null;
  }

  set(channel: Channel, state: Partial<ChannelState>) {
    Object.assign(this.mix[channel], state);
    saveMix(this.mix);
    const ctx = this.ctx;
    if (ctx) this.gains[channel].gain.setTargetAtTime(this.level(channel), ctx.currentTime, 0.15);
  }

  // a car going by on the wet lane: tyre hiss and a low engine, swelling as
  // it passes the window and panning across. dir +1 goes left to right.
  passBy(seconds: number, dir: number) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const t0 = ctx.currentTime;
    const mid = t0 + seconds / 2;
    const end = t0 + seconds;
    const pan = ctx.createStereoPanner();
    pan.pan.setValueAtTime(-0.9 * dir, t0);
    pan.pan.linearRampToValueAtTime(0.9 * dir, end);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(0.02, mid - 3);
    env.gain.exponentialRampToValueAtTime(0.35, mid);
    env.gain.exponentialRampToValueAtTime(0.02, mid + 3);
    env.gain.exponentialRampToValueAtTime(0.0001, end);
    env.connect(pan).connect(this.gains.rain);

    const hiss = this.loop(this.white);
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1400;
    bp.Q.value = 0.6;
    const hissGain = ctx.createGain();
    hissGain.gain.value = 0.5;
    hiss.connect(bp).connect(hissGain).connect(env);

    const engine = ctx.createOscillator();
    engine.type = "sawtooth";
    engine.frequency.setValueAtTime(62, t0);
    // a little doppler drop as it goes past
    engine.frequency.setValueAtTime(66, mid - 0.5);
    engine.frequency.linearRampToValueAtTime(56, mid + 0.8);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 180;
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0.25;
    engine.connect(lp).connect(engineGain).connect(env);
    engine.start(t0);

    hiss.stop(end + 0.1);
    engine.stop(end + 0.1);
    engine.onended = () => env.disconnect();
  }

  setMaster(on: boolean) {
    this.mix.master = on;
    saveMix(this.mix);
    const ctx = this.ctx;
    if (ctx) this.master.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.1);
  }

  dispose() {
    this.timers.forEach((t) => clearTimeout(t));
    void this.ctx?.close();
    this.ctx = null;
  }

  private level(c: Channel) {
    const s = this.mix[c];
    // a squared curve feels more even on a slider
    if (c === "cafe" && this.hushed) return 0;
    return s.on ? s.volume * s.volume : 0;
  }

  private loop(buffer: AudioBuffer) {
    const src = this.ctx!.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = Math.random();
    src.start(0, Math.random() * 3);
    return src;
  }

  private buildRain() {
    const ctx = this.ctx!;
    const out = this.gains.rain;
    // the hiss of it falling on the street
    const hiss = this.loop(this.white);
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 500;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 5200;
    const hissGain = ctx.createGain();
    hissGain.gain.value = 0.16;
    hiss.connect(hp).connect(lp).connect(hissGain).connect(out);
    // gusts: a slow wobble on the hiss
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const depth = ctx.createGain();
    depth.gain.value = 0.05;
    lfo.connect(depth).connect(hissGain.gain);
    lfo.start();
    // the body of it, heard through the glass
    const body = this.loop(this.brown);
    const blp = ctx.createBiquadFilter();
    blp.type = "lowpass";
    blp.frequency.value = 380;
    const bodyGain = ctx.createGain();
    bodyGain.gain.value = 0.5;
    body.connect(blp).connect(bodyGain).connect(out);

    // drips on the window, irregular
    const drip = () => {
      if (!this.ctx) return;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.white;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1800 + Math.random() * 2600;
      bp.Q.value = 6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.25 + Math.random() * 0.3, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.random() * 1.6 - 0.8;
      src.connect(bp).connect(g).connect(pan).connect(out);
      src.start(t, Math.random() * 3, 0.08);
      this.timers.push(window.setTimeout(drip, 120 + Math.random() * 900));
      if (this.timers.length > 32) this.timers.splice(0, 16);
    };
    drip();
  }

  private buildCafe() {
    const ctx = this.ctx!;
    const out = this.gains.cafe;
    // murmur: band-limited brown noise, swelling and falling like far-off talk
    for (let v = 0; v < 3; v++) {
      const src = this.loop(this.brown);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 320 + v * 140;
      bp.Q.value = 1.4;
      const g = ctx.createGain();
      g.gain.value = 0.18;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.11 + v * 0.07;
      const depth = ctx.createGain();
      depth.gain.value = 0.12;
      lfo.connect(depth).connect(g.gain);
      lfo.start(ctx.currentTime + v);
      const pan = ctx.createStereoPanner();
      pan.pan.value = (v - 1) * 0.5;
      src.connect(bp).connect(g).connect(pan).connect(out);
    }
  }
}
