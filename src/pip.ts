// the café in a small floating window: each drawn frame is copied, a few
// times a second, onto a little canvas whose stream plays in a video the
// browser pops out. low resolution and low frame rate keep it cheap.

const W = 320;
const FPS = 4;

export const pipSupported = () =>
  typeof document !== "undefined" && !!document.pictureInPictureEnabled && "captureStream" in HTMLCanvasElement.prototype;

export function createPip(onFrame: (fn: ((canvas: HTMLCanvasElement) => void) | null) => void, changed: (on: boolean) => void) {
  let video: HTMLVideoElement | null = null;
  let stream: MediaStream | null = null;

  function stop() {
    onFrame(null);
    for (const t of stream?.getTracks() ?? []) t.stop();
    if (video) {
      video.srcObject = null;
      video.remove();
    }
    video = null;
    stream = null;
    changed(false);
  }

  return {
    get on() {
      return !!video;
    },
    async toggle(source: HTMLCanvasElement) {
      if (video) {
        if (document.pictureInPictureElement) await document.exitPictureInPicture().catch(() => {});
        return stop();
      }
      const small = document.createElement("canvas");
      small.width = W;
      small.height = Math.max(1, Math.round((W * source.height) / Math.max(1, source.width)));
      const g = small.getContext("2d")!;
      let at = 0;
      onFrame((c) => {
        const now = performance.now();
        if (now - at < 1000 / FPS) return;
        at = now;
        g.drawImage(c, 0, 0, small.width, small.height);
      });
      g.drawImage(source, 0, 0, small.width, small.height);
      stream = small.captureStream(FPS);
      video = document.createElement("video");
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      video.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none";
      document.body.append(video);
      video.addEventListener("leavepictureinpicture", stop, { once: true });
      try {
        await video.play();
        await video.requestPictureInPicture();
        changed(true);
      } catch {
        stop();
      }
    },
  };
}
