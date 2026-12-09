// youtube songs play in youtube's own embedded player (the privacy-enhanced
// nocookie one), like the radio in /drive. youtube wants the player visible
// while it plays, so it sits in a small screen in the corner; hiding the screen
// stops the music for you. everyone is kept at the same point in the video.

type YTPlayer = {
  loadVideoById(o: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  stopVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getPlayerState(): number;
  setVolume(v: number): void;
  destroy(): void;
};
type YTNamespace = {
  Player: new (
    el: HTMLElement,
    opts: {
      width: number | string;
      height: number | string;
      host?: string;
      playerVars: Record<string, string | number>;
      events: {
        onReady?: (e: { target: YTPlayer }) => void;
        onStateChange?: (e: { data: number; target: YTPlayer }) => void;
        onError?: (e: { data: number; target: YTPlayer }) => void;
      };
    },
  ) => YTPlayer;
};
type YTWindow = Window & { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void };

let apiPromise: Promise<YTNamespace> | null = null;
function loadApi() {
  const w = window as YTWindow;
  if (w.YT?.Player) return Promise.resolve(w.YT);
  apiPromise ??= new Promise((resolve) => {
    w.onYouTubeIframeAPIReady = () => resolve(w.YT!);
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(s);
  });
  return apiPromise;
}

const PLAYING = 1;
// how far behind or ahead of the room before we jump back in step
const DRIFT = 3;

export class YouTubeScreen {
  private player: YTPlayer | null = null;
  private ready: Promise<YTPlayer> | null = null;
  private want: { id: string; startedAt: number } | null = null;
  private volume = 50;
  private timer = 0;
  // the video wouldn't play here (removed, region-locked, embedding off)
  onError: (() => void) | null = null;

  constructor(private mount: HTMLElement) {}

  private make() {
    this.ready ??= loadApi().then(
      (YT) =>
        new Promise<YTPlayer>((resolve) => {
          // youtube swaps this node for its iframe
          const target = document.createElement("div");
          this.mount.append(target);
          new YT.Player(target, {
            width: "100%",
            height: "100%",
            host: "https://www.youtube-nocookie.com",
            playerVars: { controls: 0, rel: 0, playsinline: 1, iv_load_policy: 3, disablekb: 1, fs: 0 },
            events: {
              onReady: (e) => {
                this.player = e.target;
                e.target.setVolume(this.volume);
                resolve(e.target);
              },
              onError: () => this.onError?.(),
            },
          });
        }),
    );
    return this.ready;
  }

  // play this video from where the room is up to (startedAt is wall-clock ms), or stop
  play(id: string | null, startedAt = 0) {
    if (id === this.want?.id && startedAt === this.want.startedAt) return;
    clearInterval(this.timer);
    if (!id) {
      this.want = null;
      this.player?.stopVideo();
      return;
    }
    this.want = { id, startedAt };
    const want = this.want;
    void this.make().then((p) => {
      // songs are given a start a moment ahead, so everyone begins together
      window.setTimeout(() => {
        if (this.want !== want) return;
        p.loadVideoById({ videoId: id, startSeconds: this.position() });
        // a slow connection or an ad can put us out of step: catch up now and then
        this.timer = window.setInterval(() => this.keepUp(), 5000);
      }, Math.max(0, startedAt - Date.now()));
    });
  }

  setVolume(v: number) {
    this.volume = Math.round(v * 100);
    this.player?.setVolume(this.volume);
  }

  private position() {
    return Math.max(0, (Date.now() - (this.want?.startedAt ?? Date.now())) / 1000);
  }

  private keepUp() {
    const p = this.player;
    if (!p || !this.want) return;
    const at = this.position();
    if (p.getPlayerState() !== PLAYING) {
      // not started yet (the gap between songs) or paused by youtube
      if (at > 0) p.playVideo();
      return;
    }
    if (Math.abs(p.getCurrentTime() - at) > DRIFT) p.seekTo(at, true);
  }
}
