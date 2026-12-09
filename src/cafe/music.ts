// the café's music: slow ambient pieces written on the spot from a seed, so
// every browser plays exactly the same notes without loading anything. each
// piece is a chord loop with pads, a soft bass and a sparse melody on keys,
// sent through a small "speaker in the room" (filtered, with reverb) so it
// sits behind the rain instead of on top of it.

import TRACK_LIST from "../../shared/tracks.json";

export type Track = { id: string; name: string; len: number };
export const TRACKS: Track[] = TRACK_LIST;
export const trackById = (id: string) => TRACKS.find((t) => t.id === id);

type Keys = "rhodes" | "piano" | "bell";
type Style = { root: number; mode: number[]; bpm: number; prog: number[]; keys: Keys; density: number; bass: boolean };

const IONIAN = [0, 2, 4, 5, 7, 9, 11];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const LYDIAN = [0, 2, 4, 6, 7, 9, 11];
const AEOLIAN = [0, 2, 3, 5, 7, 8, 10];
const MIXOLYDIAN = [0, 2, 4, 5, 7, 9, 10];

const STYLES: Record<string, Style> = {
  awning: { root: 50, mode: DORIAN, bpm: 68, prog: [0, 3, 6, 2], keys: "rhodes", density: 0.32, bass: true },
  latebus: { root: 45, mode: AEOLIAN, bpm: 64, prog: [0, 5, 2, 6], keys: "piano", density: 0.28, bass: true },
  steam: { root: 53, mode: LYDIAN, bpm: 72, prog: [0, 1, 4, 3], keys: "bell", density: 0.36, bass: false },
  lanterns: { root: 48, mode: IONIAN, bpm: 60, prog: [0, 5, 3, 4], keys: "rhodes", density: 0.24, bass: true },
  afterclose: { root: 52, mode: AEOLIAN, bpm: 58, prog: [0, 3, 5, 4], keys: "piano", density: 0.2, bass: false },
  windowseat: { root: 55, mode: MIXOLYDIAN, bpm: 70, prog: [0, 6, 3, 0], keys: "rhodes", density: 0.38, bass: true },
  tram: { root: 47, mode: DORIAN, bpm: 66, prog: [0, 2, 3, 4], keys: "bell", density: 0.3, bass: true },
  lastorder: { root: 51, mode: IONIAN, bpm: 62, prog: [0, 3, 1, 4], keys: "piano", density: 0.28, bass: true },
};

type Voice = "pad" | "bass" | Keys;
type Note = { t: number; dur: number; midi: number; vel: number; voice: Voice };

// a small seeded random, so the same track id always gives the same notes
function seeded(text: string) {
  let a = 2166136261;
  for (const c of text) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// write out every note of a piece, in order
export function compose(track: Track): Note[] {
  const s = STYLES[track.id];
  const rnd = seeded(track.id);
  const beat = 60 / s.bpm;
  const chordLen = beat * 8; // two bars of four
  const deg = (d: number) => s.root + 12 * Math.floor(d / 7) + s.mode[((d % 7) + 7) % 7];
  const notes: Note[] = [];
  const end = track.len - 6;
  let melody = 9; // scale step the tune wanders from
  for (let c = 0, t = 0; t < end; c++, t += chordLen) {
    const d = s.prog[c % s.prog.length];
    const part = t / end;
    // a quiet start and end: pads alone for the first chords and the last
    const quiet = c < 2 || part > 0.9;
    const thin = part > 0.62 && part < 0.75; // a breather two thirds in
    for (const step of [0, 2, 4, 6]) notes.push({ t, dur: chordLen + 1.2, midi: deg(d + step) + 12, vel: step === 6 ? 0.5 : 0.7, voice: "pad" });
    if (s.bass && !quiet) {
      notes.push({ t, dur: beat * 3.6, midi: deg(d) - 12, vel: 0.8, voice: "bass" });
      notes.push({ t: t + beat * 4, dur: beat * 3.6, midi: deg(d + (rnd() < 0.3 ? 4 : 0)) - 12, vel: 0.65, voice: "bass" });
    }
    if (quiet || thin) continue;
    // keys: a broken chord now and then, and a sparse tune on half beats
    if (rnd() < 0.5) {
      for (const [i, step] of [0, 2, 4, 7].entries()) notes.push({ t: t + i * beat * 0.5, dur: beat * 3, midi: deg(d + step) + 12, vel: 0.35, voice: s.keys });
    }
    for (let h = 0; h < 16; h++) {
      if (rnd() > s.density) continue;
      melody += Math.round((rnd() - 0.5) * 4);
      // drift back towards the middle so it doesn't wander off the keyboard
      if (melody > 13) melody -= 2;
      if (melody < 5) melody += 2;
      notes.push({ t: t + h * beat * 0.5 + (rnd() - 0.5) * 0.04, dur: beat * (1 + rnd() * 2), midi: deg(melody) + 12, vel: 0.45 + rnd() * 0.35, voice: s.keys });
    }
  }
  return notes.sort((a, b) => a.t - b.t);
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

const LOOKAHEAD = 2.5; // seconds scheduled ahead (background tabs tick slowly)
const FADE_IN = 4;
const FADE_OUT = 6;

// plays one piece at a time into the café's speakers
export class MusicPlayer {
  private ctx: AudioContext;
  private bus: GainNode;
  private wobble: GainNode;
  private track: Track | null = null;
  private key = "";
  private notes: Note[] = [];
  private next = 0;
  private start = 0; // audio-clock time of the piece's beat zero
  private out: GainNode | null = null;
  private timer = 0;

  constructor(ctx: AudioContext, speaker: AudioNode) {
    this.ctx = ctx;
    // the speaker: no deep bass or fizzy top, a little room around it
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.5;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 70;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 2800;
    lp.Q.value = 0.4;
    const dry = ctx.createGain();
    dry.gain.value = 0.7;
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    const room = ctx.createConvolver();
    room.buffer = this.impulse(3.2);
    this.bus.connect(hp).connect(lp);
    lp.connect(dry).connect(speaker);
    lp.connect(room).connect(wet).connect(speaker);
    // worn tape: everything drifts a few cents, slowly
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.23;
    this.wobble = ctx.createGain();
    this.wobble.gain.value = 7;
    lfo.connect(this.wobble);
    lfo.start();
  }

  // play this piece from where the room is up to (startedAt is wall-clock ms), or stop
  play(trackId: string | null, startedAt = 0) {
    const key = trackId ? `${trackId}@${startedAt}` : "";
    if (key === this.key) return;
    this.key = key;
    this.stop();
    const track = trackId ? trackById(trackId) : undefined;
    if (!track || !STYLES[track.id]) return;
    const ctx = this.ctx;
    this.track = track;
    this.notes = compose(track);
    this.next = 0;
    this.start = ctx.currentTime + (startedAt - Date.now()) / 1000;
    const out = ctx.createGain();
    // fade in from wherever you joined, and out at the end
    const now = ctx.currentTime;
    const begin = Math.max(now, this.start);
    const finish = this.start + track.len;
    out.gain.setValueAtTime(0, now);
    out.gain.setValueAtTime(0, begin);
    out.gain.linearRampToValueAtTime(1, begin + (this.start >= now ? FADE_IN : 2));
    out.gain.setValueAtTime(1, Math.max(begin + FADE_IN, finish - FADE_OUT));
    out.gain.linearRampToValueAtTime(0, finish);
    out.connect(this.bus);
    this.out = out;
    this.tick();
    this.timer = window.setInterval(() => this.tick(), 250);
  }

  // how far into the current piece, in seconds
  get elapsed() {
    return this.track ? this.ctx.currentTime - this.start : 0;
  }

  stop() {
    clearInterval(this.timer);
    const out = this.out;
    this.out = null;
    this.track = null;
    if (!out) return;
    const t = this.ctx.currentTime;
    out.gain.cancelScheduledValues(t);
    out.gain.setValueAtTime(out.gain.value, t);
    out.gain.linearRampToValueAtTime(0, t + 1.5);
    window.setTimeout(() => out.disconnect(), 1700);
  }

  private tick() {
    const out = this.out;
    if (!out) return;
    const now = this.ctx.currentTime;
    const horizon = now + LOOKAHEAD;
    while (this.next < this.notes.length) {
      const n = this.notes[this.next];
      const at = this.start + n.t;
      if (at > horizon) break;
      this.next++;
      if (at + n.dur < now) continue;
      if (at < now) {
        // joined partway: long notes come in softly, short ones are skipped
        if (n.voice === "pad" || n.voice === "bass") this.voice(n, now + 0.05, at + n.dur - now, out, true);
        continue;
      }
      this.voice(n, at, n.dur, out, false);
    }
    if (this.next >= this.notes.length && now > this.start + (this.track?.len ?? 0)) this.stop();
  }

  private osc(type: OscillatorType, freq: number, at: number, end: number) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    this.wobble.connect(o.detune);
    o.start(at);
    o.stop(end);
    o.onended = () => this.wobble.disconnect(o.detune);
    return o;
  }

  private voice(n: Note, at: number, dur: number, out: AudioNode, late: boolean) {
    const ctx = this.ctx;
    const f = hz(n.midi);
    const g = ctx.createGain();
    g.connect(out);
    const env = g.gain;
    env.setValueAtTime(0, at);
    let end: number;
    if (n.voice === "pad") {
      // two detuned saws through a dark filter, slow in and out
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 700 + n.vel * 300;
      lp.connect(g);
      end = at + dur + 2.5;
      for (const cents of [-7, 7]) {
        const o = this.osc("sawtooth", f, at, end);
        o.detune.value = cents;
        o.connect(lp);
      }
      env.linearRampToValueAtTime(0.03 * n.vel, at + (late ? 1.5 : 2.2));
      env.setValueAtTime(0.03 * n.vel, at + dur);
      env.linearRampToValueAtTime(0, end);
    } else if (n.voice === "bass") {
      end = at + dur + 0.6;
      this.osc("sine", f, at, end).connect(g);
      env.linearRampToValueAtTime(0.16 * n.vel, at + (late ? 1 : 0.08));
      env.setValueAtTime(0.16 * n.vel, at + dur);
      env.linearRampToValueAtTime(0, end);
    } else if (n.voice === "rhodes") {
      // electric piano: a sine with a quick metallic bloom from fm
      end = at + dur + 2;
      const car = this.osc("sine", f, at, end);
      const mod = this.osc("sine", f, at, end);
      const depth = ctx.createGain();
      depth.gain.setValueAtTime(f * 1.4 * n.vel, at);
      depth.gain.exponentialRampToValueAtTime(f * 0.05, at + 0.6);
      mod.connect(depth).connect(car.frequency);
      car.connect(g);
      env.linearRampToValueAtTime(0.11 * n.vel, at + 0.008);
      env.exponentialRampToValueAtTime(0.0004, end);
    } else if (n.voice === "piano") {
      // a soft felt piano: triangle and an octave sine, darkened
      end = at + dur + 2.5;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(2200, at);
      lp.frequency.exponentialRampToValueAtTime(700, at + 1.5);
      lp.connect(g);
      this.osc("triangle", f, at, end).connect(lp);
      const up = ctx.createGain();
      up.gain.value = 0.3;
      this.osc("sine", f * 2, at, end).connect(up).connect(lp);
      env.linearRampToValueAtTime(0.13 * n.vel, at + 0.012);
      env.exponentialRampToValueAtTime(0.0004, end);
    } else {
      // bell or kalimba: a sine and a bright inharmonic partial that dies first
      end = at + 2.2;
      this.osc("sine", f, at, end).connect(g);
      const ping = ctx.createGain();
      ping.gain.setValueAtTime(0.25, at);
      ping.gain.exponentialRampToValueAtTime(0.001, at + 0.4);
      this.osc("sine", f * 3.01, at, end).connect(ping).connect(g);
      env.linearRampToValueAtTime(0.09 * n.vel, at + 0.005);
      env.exponentialRampToValueAtTime(0.0004, end);
    }
    window.setTimeout(() => g.disconnect(), (end - ctx.currentTime + 0.5) * 1000);
  }

  // a made-up room: decaying stereo noise
  private impulse(seconds: number) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2.6;
    }
    return buf;
  }
}
