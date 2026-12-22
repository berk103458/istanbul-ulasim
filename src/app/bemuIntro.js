// BeMu Studio açılış animasyonu: Boxquake'teki Flutter introsunun (packages/bemu_intro) canvas portu.
//
// Akış: küpün sol, sağ ve üst yüzü gelip oturur → üstteki devre çizgisi ve halkalar → B ve M yüzlere
// basılır → "BeMu" harfleri yükselir, "STUDIO" açılır, alt yazı belirir → alttaki halkalı çizgi akar.
// Yalnız yerel uygulamada (Capacitor) ve soğuk açılışta bir kez oynar; web sitesinde oynamaz.
// Uygulama arkada yüklenmeye devam eder; dokununca kapanır; hareket azaltmada statik logo.
//
// Çizim ayrı bir worker'dadır (bemuIntroWorker.js): harita ve veriler yüklenirken ana iş parçacığı
// donsa da animasyon takılmaz. Worker çalışmazsa aynı çizim ana iş parçacığında oynar; orada donma
// sonrası animasyon sıçramaz, kaldığı yerden sürer (createIntroClock).

import { BEMU, createIntroPlayer, loadIntroFonts } from "./bemuIntroDraw.js";

const FADE_MS = 220;
// Worker bu sürede ilk kareyi çizmezse yedek yola geçilir.
const WORKER_START_MS = 700;

/**
 * Tam ekran introyu başlatır; bittiğinde (ya da geçilince) kaldırır.
 * `started`: ilk kare ekrana verildiğinde (ya da intro kapandığında) çözülür. Worker'ın canvas'ı
 * sayfaya ana iş parçacığında bağlanır; ağır yükleme bundan önce başlarsa intro boş zeminde bekler.
 */
export function playIntro({ win = window, onDone } = {}) {
  const doc = win.document;
  const reduce = Boolean(win.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  const root = doc.createElement("div");
  root.id = "bemu-intro";
  root.setAttribute("aria-hidden", "true");
  root.style.cssText =
    `position:fixed;inset:0;z-index:2147483647;background:${BEMU.bg};` +
    `transition:opacity ${FADE_MS}ms ease-out;will-change:opacity;touch-action:none;cursor:pointer;` +
    "padding-bottom:env(safe-area-inset-bottom,0px);box-sizing:border-box";
  (doc.body || doc.documentElement).appendChild(root);

  const measure = () => ({
    w: win.innerWidth,
    h: win.innerHeight,
    dpr: Math.min(3, win.devicePixelRatio || 1),
    safeBottom: parseFloat(win.getComputedStyle(root).paddingBottom) || 0,
  });
  const addCanvas = () => {
    const canvas = doc.createElement("canvas");
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
    root.replaceChildren(canvas);
    return canvas;
  };

  let done = false;
  let engine = null; // { resize(size), stop(), dispose() }
  let markStarted;
  const started = new Promise((resolve) => {
    markStarted = resolve;
  });
  const firstFrame = () => {
    // İki kare: worker'ın yüzeyi sayfaya bu arada bağlanır.
    win.requestAnimationFrame(() => win.requestAnimationFrame(() => markStarted()));
  };

  const onResize = () => engine?.resize(measure());
  win.addEventListener("resize", onResize);

  const finish = () => {
    if (done) return;
    done = true;
    win.removeEventListener("resize", onResize);
    markStarted();
    engine?.stop();
    doc.documentElement.classList.remove("bemu-intro-on");
    root.style.pointerEvents = "none";
    root.style.opacity = "0";
    // Worker son kareyi solma bitene kadar tutar; erken kapatılırsa canvas boşalır.
    let removed = false;
    const remove = () => {
      if (removed) return;
      removed = true;
      root.remove();
      engine?.dispose();
    };
    // Ana iş parçacığı meşgulse solma geç başlar: süreye değil, solmanın bitişine bakılır.
    root.addEventListener("transitionend", remove);
    win.setTimeout(remove, FADE_MS + 600);
    onDone?.();
  };

  const playOnMainThread = () => {
    const canvas = addCanvas();
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      finish();
      return;
    }
    const player = createIntroPlayer({
      canvas,
      ctx,
      size: measure(),
      reduce,
      raf: (callback) => win.requestAnimationFrame(callback),
      onFirst: firstFrame,
      onDone: finish,
    });
    engine = { resize: player.resize, stop: player.stop, dispose() {} };
    root.dataset.cizim = "main";
    loadIntroFonts(doc.fonts).then(player.start, player.start);
  };

  const playInWorker = () => {
    const canvas = addCanvas();
    if (typeof Worker !== "function" || typeof canvas.transferControlToOffscreen !== "function") return false;
    let worker;
    try {
      worker = new Worker(new URL("./bemuIntroWorker.js", import.meta.url), { type: "module" });
      const offscreen = canvas.transferControlToOffscreen();
      worker.postMessage({ type: "init", canvas: offscreen, size: measure(), reduce }, [offscreen]);
    } catch {
      worker?.terminate();
      return false;
    }
    let drawing = false;
    let failed = false;
    const fail = () => {
      if (failed || done) return;
      // Animasyon başladıktan sonra bozulursa baştan oynatmak yerine kapanır.
      if (drawing) {
        finish();
        return;
      }
      failed = true;
      win.clearTimeout(watchdog);
      worker.terminate();
      playOnMainThread();
    };
    const watchdog = win.setTimeout(() => {
      // Sırada bekleyen "first" iletisi varsa önce o işlensin.
      win.setTimeout(() => {
        if (!drawing) fail();
      }, 50);
    }, WORKER_START_MS);
    worker.onerror = (event) => {
      event.preventDefault?.();
      fail();
    };
    worker.onmessage = ({ data }) => {
      if (failed) return;
      if (data === "first") {
        drawing = true;
        win.clearTimeout(watchdog);
        firstFrame();
      } else if (data === "done") finish();
      else if (data === "unsupported") fail();
    };
    engine = {
      resize: (size) => worker.postMessage({ type: "resize", size }),
      stop: () => {
        win.clearTimeout(watchdog);
        worker.postMessage({ type: "stop" });
      },
      dispose: () => worker.terminate(),
    };
    root.dataset.cizim = "worker";
    return true;
  };

  // Dokunuş introyu hemen kapatır (uygulama arkada yüklenmeye devam ediyor).
  root.addEventListener("pointerdown", finish);
  if (!playInWorker()) playOnMainThread();
  return { root, finish, started };
}
