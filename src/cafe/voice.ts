// voice at your table: opt-in and peer to peer. the server only passes the
// connection setup between people at the same table who both turned it on
// (and haven't blocked each other); the sound itself goes straight between
// browsers, so each side learns the other's network address.

type Data = { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit };

const ICE: RTCIceServer[] = [{ urls: (import.meta.env.VITE_STUN as string | undefined) ?? "stun:stun.l.google.com:19302" }];

export function createVoice(o: {
  me: () => number | null;
  toggle: (on: boolean) => void;
  send: (to: number, data: Data) => void;
  changed: (s: { on: boolean; muted: boolean; peers: number }) => void;
}) {
  let stream: MediaStream | null = null;
  let muted = false;
  let allowed = new Set<number>();
  const pcs = new Map<number, { pc: RTCPeerConnection; audio: HTMLAudioElement; early: RTCIceCandidateInit[] }>();
  const tell = () => o.changed({ on: !!stream, muted, peers: [...pcs.values()].filter((p) => p.pc.connectionState === "connected").length });

  function close(id: number) {
    const p = pcs.get(id);
    if (!p) return;
    p.pc.close();
    p.audio.srcObject = null;
    p.audio.remove();
    pcs.delete(id);
  }

  function peer(id: number) {
    let p = pcs.get(id);
    if (p) return p;
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const audio = document.createElement("audio");
    audio.autoplay = true;
    p = { pc, audio, early: [] };
    pcs.set(id, p);
    for (const t of stream!.getAudioTracks()) pc.addTrack(t, stream!);
    pc.onicecandidate = (e) => e.candidate && o.send(id, { ice: e.candidate.toJSON() });
    pc.ontrack = (e) => {
      audio.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      void audio.play().catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") close(id);
      tell();
    };
    return p;
  }

  async function offer(id: number) {
    const { pc } = peer(id);
    await pc.setLocalDescription(await pc.createOffer());
    o.send(id, { sdp: pc.localDescription!.toJSON() });
  }

  return {
    get on() {
      return !!stream;
    },
    async start() {
      if (stream) return;
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      muted = false;
      o.toggle(true);
      tell();
    },
    stop() {
      if (!stream) return;
      o.toggle(false);
      for (const id of [...pcs.keys()]) close(id);
      for (const t of stream.getTracks()) t.stop();
      stream = null;
      allowed = new Set();
      tell();
    },
    mute(on = !muted) {
      muted = on;
      for (const t of stream?.getAudioTracks() ?? []) t.enabled = !muted;
      tell();
    },
    // who else at the table has voice on: the lower id calls, so two never call at once
    voices(ids: number[]) {
      allowed = new Set(ids);
      if (!stream) return;
      for (const id of [...pcs.keys()]) if (!allowed.has(id)) close(id);
      const me = o.me();
      for (const id of ids) if (!pcs.has(id) && me !== null && me < id) void offer(id).catch(() => close(id));
      tell();
    },
    async rtc(from: number, d: Data) {
      if (!stream || !allowed.has(from) || !d || typeof d !== "object") return;
      const p = peer(from);
      try {
        if (d.sdp) {
          await p.pc.setRemoteDescription(d.sdp);
          for (const c of p.early.splice(0)) await p.pc.addIceCandidate(c);
          if (d.sdp.type === "offer") {
            await p.pc.setLocalDescription(await p.pc.createAnswer());
            o.send(from, { sdp: p.pc.localDescription!.toJSON() });
          }
        } else if (d.ice) {
          if (p.pc.remoteDescription) await p.pc.addIceCandidate(d.ice);
          else p.early.push(d.ice);
        }
      } catch {
        close(from);
        tell();
      }
    },
  };
}
