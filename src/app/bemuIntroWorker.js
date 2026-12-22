// BeMu introsunu ana iş parçacığından bağımsız çizer (OffscreenCanvas). Uygulama açılırken ana iş
// parçacığı yüzlerce ms meşgul kalsa da kareler akar.
// Gelen: { type: "init", canvas, size, reduce } · { type: "resize", size } · { type: "stop" }
// Giden: "first" (ilk kare çizildi) · "done" (son kare çizildi) · "unsupported" (yedek yol gerekli)
import { createIntroPlayer, loadIntroFonts } from "./bemuIntroDraw.js";

let player = null;

self.onmessage = ({ data }) => {
  if (data.type === "resize") player?.resize(data.size);
  else if (data.type === "stop") player?.stop();
  else if (data.type === "init") {
    const ctx = data.canvas.getContext("2d");
    if (!ctx || typeof self.requestAnimationFrame !== "function" || typeof FontFace !== "function" || !self.fonts) {
      self.postMessage("unsupported");
      return;
    }
    player = createIntroPlayer({
      canvas: data.canvas,
      ctx,
      size: data.size,
      reduce: data.reduce,
      raf: (callback) => self.requestAnimationFrame(callback),
      onFirst: () => self.postMessage("first"),
      onDone: () => self.postMessage("done"),
    });
    loadIntroFonts(self.fonts).then(player.start, player.start);
  }
};
