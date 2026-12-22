import { t } from "../i18n/index.js";
import { esc } from "../ui/html.js";
import { iconSvg } from "../ui/icons.js";

export const IOS_INSTALL_DISMISSED_KEY = "istanbul-ulasim.iosInstallDismissed";

export const THEME_CHROME = {
  iskele: { themeColor: "#f7f6f2", statusBarStyle: "default" },
  harita: { themeColor: "#faf9f6", statusBarStyle: "default" },
  peron: { themeColor: "#0e1114", statusBarStyle: "black-translucent" },
};

export function isIosSafari(nav = globalThis.navigator) {
  const ua = String(nav?.userAgent || "");
  if (!ua) return false;
  const isIosDevice =
    /iPhone|iPad|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && Number(nav?.maxTouchPoints) > 1);
  if (!isIosDevice) return false;
  const isSafari = /AppleWebKit/i.test(ua) && /Safari/i.test(ua);
  const isOtherBrowser =
    /CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser|GSA|DuckDuckGo|FBAN|FBAV|Instagram|Line|MicroMessenger/i.test(ua);
  return isSafari && !isOtherBrowser;
}

export function isStandaloneDisplay(win = globalThis.window, nav = globalThis.navigator) {
  if (nav?.standalone === true) return true;
  if (win?.matchMedia?.("(display-mode: standalone)")?.matches) return true;
  if (win?.Capacitor?.isNativePlatform?.()) return true;
  return false;
}

export async function requestPersistentStorage(nav = globalThis.navigator) {
  const storage = nav?.storage;
  if (!storage || typeof storage.persist !== "function") return false;
  try {
    if (typeof storage.persisted === "function" && (await storage.persisted())) {
      return true;
    }
    return Boolean(await storage.persist());
  } catch {
    return false;
  }
}

export function syncThemeMeta({
  theme = "iskele",
  colorMode = "light",
  modePreference = "system",
  doc = globalThis.document,
  getComputedStyleFn = globalThis.getComputedStyle,
} = {}) {
  const modeKey = colorMode === "dark" ? "dark" : "light";
  const activeSpec = THEME_CHROME[modeKey === "dark" ? "peron" : theme] || THEME_CHROME.iskele;

  let activeColor = activeSpec.themeColor;
  if (doc?.documentElement && typeof getComputedStyleFn === "function") {
    try {
      const computed = getComputedStyleFn(doc.documentElement)?.getPropertyValue?.("--status-bg")?.trim();
      if (computed) activeColor = computed;
    } catch {
      // Fallback to THEME_CHROME defaults in non-browser environments.
    }
  }

  if (doc) {
    const themeMetas = doc.querySelectorAll?.('meta[name="theme-color"]') || [];
    for (const meta of themeMetas) {
      const media = String(meta.getAttribute?.("media") || "");
      let content = activeColor;
      if (modePreference === "system") {
        if (/prefers-color-scheme\s*:\s*light/i.test(media)) {
          content = modeKey === "light" ? activeColor : THEME_CHROME.iskele.themeColor;
        } else if (/prefers-color-scheme\s*:\s*dark/i.test(media)) {
          content = modeKey === "dark" ? activeColor : THEME_CHROME.peron.themeColor;
        }
      }
      meta.setAttribute("content", content);
    }

    const statusBarMeta = doc.querySelector?.('meta[name="apple-mobile-web-app-status-bar-style"]');
    statusBarMeta?.setAttribute("content", activeSpec.statusBarStyle);
  }

  return {
    themeColor: activeColor,
    statusBarStyle: activeSpec.statusBarStyle,
  };
}

function readDismissed(storage) {
  try {
    return storage?.getItem?.(IOS_INSTALL_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function writeDismissed(storage) {
  try {
    storage?.setItem?.(IOS_INSTALL_DISMISSED_KEY, "1");
    return true;
  } catch {
    return false;
  }
}

export function createPwaInstall(
  S,
  {
    sayfa,
    panelYenile,
    win = globalThis.window,
    nav = globalThis.navigator,
    doc = globalThis.document,
    storage,
    reload,
  } = {}
) {
  const prefStorage = storage !== undefined ? storage : globalThis.localStorage;
  const doReload = reload || (() => win?.location?.reload?.());

  let deferredInstallPrompt = null;
  let iosBannerDismissed = readDismissed(prefStorage);
  let waitingWorker = null;
  let updateAvailable = false;
  let updateDismissed = false;
  let reloadOnControllerChange = false;
  let reloaded = false;

  function triggerReload() {
    if (reloaded) return;
    reloaded = true;
    doReload();
  }

  function showUpdate(worker) {
    waitingWorker = worker ?? null;
    updateAvailable = true;
    updateDismissed = false;
    panelYenile?.();
  }

  function shouldShowIosInstallBanner() {
    if (S.sekme !== "yakin" || S.yigin.length) return false;
    if (deferredInstallPrompt || iosBannerDismissed) return false;
    return isIosSafari(nav) && !isStandaloneDisplay(win, nav);
  }

  function renderBanner() {
    let updateBanner = "";
    if (updateAvailable && !updateDismissed) {
      updateBanner = `
        <div class="duyuru bilgi pwa-banner pwa-update-banner" id="pwaUpdateBanner" role="status" aria-live="polite">
          <span class="duyuru-ikon pwa-banner-ikon">${iconSvg("refresh", 18)}</span>
          <span class="pwa-banner-metin">
            <strong class="pwa-banner-baslik">${esc(t("common.updateReady"))}</strong>
            <span aria-hidden="true">—</span>
          </span>
          <span class="pwa-banner-aksiyon">
            <button type="button" class="btn kucuk birincil" id="pwaYenileBtn">${esc(t("common.updateReload"))}</button>
            <button type="button" class="btn kucuk pwa-kapat-btn" id="pwaUpdateKapatBtn" aria-label="${esc(t("common.updateDismiss"))}">×</button>
          </span>
        </div>`;
    }

    let installBanner = "";
    if (deferredInstallPrompt && S.sekme === "yakin" && !S.yigin.length) {
      installBanner = `
        <div class="duyuru bilgi pwa-banner" id="pwaBanner">
          <span class="pwa-banner-metin">${esc(t("common.installBanner"))}</span>
          <span class="pwa-banner-aksiyon">
            <button type="button" class="btn kucuk birincil" id="pwaKurBtn">${esc(t("common.installBtn"))}</button>
            <button type="button" class="btn kucuk pwa-kapat-btn" id="pwaKapatBtn" aria-label="${esc(t("common.close"))}">×</button>
          </span>
        </div>`;
    } else if (shouldShowIosInstallBanner()) {
      installBanner = `
        <div class="duyuru bilgi pwa-banner pwa-ios-banner" id="pwaIosBanner" role="region" aria-label="${esc(t("common.iosInstallTitle"))}">
          <span class="duyuru-ikon pwa-banner-ikon">${iconSvg("share", 18)}</span>
          <span class="pwa-banner-metin">
            <strong class="pwa-banner-baslik">${esc(t("common.iosInstallTitle"))}</strong>
            <span class="pwa-banner-alt">${esc(t("common.iosInstallHint"))}</span>
          </span>
          <button type="button" class="btn kucuk pwa-kapat-btn" id="pwaIosKapatBtn" aria-label="${esc(t("common.iosInstallDismiss"))}">×</button>
        </div>`;
    }
    return updateBanner + installBanner;
  }

  async function install() {
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice.catch(() => {});
    dismiss();
  }

  function dismiss() {
    deferredInstallPrompt = null;
    doc?.querySelector?.("#pwaBanner")?.remove();
  }

  function dismissIosBanner() {
    iosBannerDismissed = true;
    writeDismissed(prefStorage);
    doc?.querySelector?.("#pwaIosBanner")?.remove();
  }

  function dismissUpdateBanner() {
    updateDismissed = true;
    doc?.querySelector?.("#pwaUpdateBanner")?.remove();
  }

  function applyUpdate() {
    if (
      waitingWorker &&
      waitingWorker.state !== "activated" &&
      waitingWorker.state !== "redundant" &&
      typeof waitingWorker.postMessage === "function"
    ) {
      reloadOnControllerChange = true;
      waitingWorker.postMessage({ type: "SKIP_WAITING" });
      return true;
    }
    triggerReload();
    return true;
  }

  function handleClick(target) {
    if (!target?.closest) return false;
    if (target.closest("#pwaYenileBtn")) return applyUpdate();
    if (target.closest("#pwaUpdateKapatBtn")) {
      dismissUpdateBanner();
      return true;
    }
    if (target.closest("#pwaIosKapatBtn")) {
      dismissIosBanner();
      return true;
    }
    if (target.closest("#pwaKurBtn") && deferredInstallPrompt) return install();
    if (target.closest("#pwaKapatBtn")) {
      dismiss();
      return true;
    }
    return false;
  }

  function watchInstalling(worker, hadController) {
    if (!worker || !hadController) return;
    worker.addEventListener?.("statechange", () => {
      if (worker.state === "installed" && hadController) {
        showUpdate(worker);
      }
    });
  }

  function bind() {
    void requestPersistentStorage(nav);

    const loc = win?.location || globalThis.location;
    // Android/iOS uygulamasında dosyalar paketin içinden gelir: service worker gereksiz ve eski
    // kabuğu önbellekten sunabilir. Önceki sürümlerden kalan kayıt ve önbellekler temizlenir.
    if (win?.Capacitor?.isNativePlatform?.() === true) {
      nav?.serviceWorker?.getRegistrations?.()
        .then((list) => list.forEach((r) => r.unregister()))
        .catch(() => {});
      win.caches?.keys?.()
        // Harita deposu (map/tileStore.js) kalır: çevrimdışı harita ondan açılır.
        .then((keys) => keys.filter((k) => !k.startsWith("ulasim-harita")).forEach((k) => win.caches.delete(k)))
        .catch(() => {});
    } else if (
      nav &&
      "serviceWorker" in nav &&
      nav.serviceWorker &&
      loc &&
      (loc.protocol === "https:" || loc.hostname === "localhost" || loc.hostname === "127.0.0.1")
    ) {
      const hadController = Boolean(nav.serviceWorker.controller);

      nav.serviceWorker.addEventListener?.("controllerchange", () => {
        if (reloadOnControllerChange) {
          triggerReload();
          return;
        }
        if (hadController) {
          showUpdate(null);
        }
      });

      nav.serviceWorker
        .register("./sw.js")
        .then((registration) => {
          if (!registration) return;
          if (registration.waiting && hadController) {
            showUpdate(registration.waiting);
          }
          if (registration.installing) {
            watchInstalling(registration.installing, hadController);
          }
          registration.addEventListener?.("updatefound", () => {
            watchInstalling(registration.installing, hadController);
          });
        })
        .catch(() => {});
    }

    win?.addEventListener?.("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (sayfa?.()?.tur === "yakin") panelYenile?.();
    });
  }

  return { bind, handleClick, renderBanner, shouldShowIosInstallBanner };
}
