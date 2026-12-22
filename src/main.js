import "./styles/index.css";
import "./styles/tokens.css";
import "./styles/kabuk.css";
import "./styles/components.css";
import "./styles/map.css";
import "./styles/ekranlar.css";
import "./styles/utilities.css";
import "./styles/weather.css";
import "./styles/ana.css";
import "./styles/rota.css";
// Static index.html markup depends on these; keep them in the render-blocking stylesheet
// instead of the lazily loaded application chunk.
import "./map/pilotLayersStyles.css";
import "./styles/offlineRailScreen.css";
import { installErrorReporting } from "./core/errorReport.js";
import { shouldPlayIntro } from "./app/bemuIntroGate.js";

// BeMu Studio introsu: yalnız yerel uygulamada, soğuk açılışta bir kez. Uygulama arkada yüklenir.
let introStarted = null;
if (shouldPlayIntro()) {
  // Ayrı parça: web sitesi ziyaretçisi intro kodunu ve yazı tiplerini hiç indirmez.
  introStarted = import("./app/bemuIntro.js")
    .then(({ playIntro }) => playIntro().started)
    .catch((error) => {
      document.documentElement.classList.remove("bemu-intro-on");
      console.error("Intro oynatılamadı", error);
    });
}

// Sahadaki yakalanmamış hatalar kendi /api/err ucumuza gider (yalnız üretim derlemesinde).
// Yerel uygulamada göreli /api yoktur; bridge.js DEFAULT_PROXY_BASE ile aynı alan adı kullanılır.
const native = Boolean(window.Capacitor?.isNativePlatform?.());
const errors = import.meta.env?.PROD
  ? installErrorReporting({
      url: native ? "https://istanbululasim.org/api/err" : "/api/err",
      version: typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "",
      runtime: native ? "capacitor" : "web",
    })
  : null;

// The static shell in index.html paints without JavaScript. The application (MapLibre, map
// controller, views) is downloaded and evaluated only after that first frame. The chunks are
// deliberately not modulepreloaded: on a slow connection they compete with the stylesheet and
// delay the first paint more than they speed up the map.
// The download starts once the browser has reported the first contentful paint (the static
// heading and text in #ilkEkran), not merely after the first frame: a frame without text does
// not count, and a request started before that paint competes with it on a slow connection.
function afterFirstPaint() {
  return new Promise((resolve) => {
    if (document.hidden || typeof requestAnimationFrame !== "function") {
      resolve();
      return;
    }
    let done = false;
    let observer = null;
    const go = () => {
      if (done) return;
      done = true;
      clearTimeout(fallback);
      observer?.disconnect();
      setTimeout(resolve, 0);
    };
    // A hidden or throttled tab may never deliver the paint entry or the frame callback.
    const fallback = setTimeout(go, 500);
    try {
      if (globalThis.PerformanceObserver?.supportedEntryTypes?.includes("paint")) {
        observer = new PerformanceObserver((list) => {
          if (list.getEntriesByName("first-contentful-paint").length) requestAnimationFrame(go);
        });
        observer.observe({ type: "paint", buffered: true });
        return;
      }
    } catch {
      // fall through to the frame callback
    }
    requestAnimationFrame(go);
  });
}

// With the intro on, the page's own first paint is the intro. It is drawn in a worker, but its canvas
// is attached to the page by the main thread, so the heavy chunks start right after its first frame.
function afterIntroStarts(started) {
  return Promise.race([started, new Promise((resolve) => setTimeout(resolve, 1000))]);
}

(introStarted ? afterIntroStarts(introStarted) : afterFirstPaint())
  .then(() => import("./app/bootstrap.js"))
  .then(({ bootstrap }) => bootstrap())
  .catch((error) => {
    console.error("Uygulama başlatılamadı", error);
    errors?.report(error);
  });
