// ---- Birleşik Platform Köprüsü: Capacitor Android / Web Proxy / Node ----
let customProxyBase = "";
// Yerel uygulama için varsayılan yedek proxy; hesap API'sinin CORS köken listesindeki adresle aynıdır.
export const DEFAULT_PROXY_BASE = "https://istanbul-ulasim.pages.dev";
export const DEFAULT_HTTP_TIMEOUT_MS = 25000;
// Proxy 404/405 verdikten sonra en çok bu kadar istek atlanır ya da bu süre beklenir, sonra yeniden denenir.
export const PROXY_RETRY_AFTER_SKIPS = 2;
export const PROXY_RETRY_AFTER_MS = 30000;
let proxyMissing = null;

function isProxyMissing() {
  if (!proxyMissing) return false;
  if (proxyMissing.skips >= PROXY_RETRY_AFTER_SKIPS || Date.now() - proxyMissing.at >= PROXY_RETRY_AFTER_MS) {
    proxyMissing = null;
    return false;
  }
  proxyMissing.skips++;
  return true;
}

function noProxyError() {
  const e = new Error("Static hosting (proxy yok)");
  e.noProxy = true;
  e.status = 0;
  e.code = "no_proxy";
  return e;
}

/**
 * Ağ katmanı hatası: HTTP yanıtı hiç gelmedi. `status` her zaman 0'dır;
 * `code`: "timeout" (süre doldu) | "offline" (cihaz çevrimdışı) | "abort" (istek iptal edildi) | "network".
 */
export function transportError(code, cause) {
  const e = new Error(`İstek tamamlanamadı (${code})`, cause ? { cause } : undefined);
  e.status = 0;
  e.code = code;
  e.retryAfter = null;
  return e;
}

function isOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}
const unsupportedJourney = () => ({
  status: "unsupported",
  reason: "android-journey-unavailable",
  gpsStatus: null,
  gpsAgeMs: null,
  progress: null,
  alarm: null,
  lastAlarm: null,
});

function androidJourney() {
  if (typeof window === "undefined" || window.Capacitor?.getPlatform?.() !== "android") return null;
  return window.Capacitor.Plugins?.Journey;
}

// Aktif Capacitor platformu: "android" | "ios" | "web" | null (native değil / bilinmiyor)
function capacitorPlatform() {
  if (typeof window === "undefined") return null;
  const platform = window.Capacitor?.getPlatform?.();
  return typeof platform === "string" ? platform : null;
}

function isIosNative() {
  return capacitorPlatform() === "ios";
}

// ---- Platforma göre User-Agent ----
// Android davranışı korunur; iOS kendi UA'ını gönderir, diğer ortamlar jenerik kalır.
const ANDROID_USER_AGENT = "Mozilla/5.0 (Linux; Android 14; Mobile) IstanbulUlasim/4.0";
const IOS_USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 IstanbulUlasim/4.0";

function nativeUserAgent() {
  const platform = capacitorPlatform();
  if (platform === "android") return ANDROID_USER_AGENT;
  if (platform === "ios") return IOS_USER_AGENT;
  return "IstanbulUlasim/4.0";
}
try {
  const saved = localStorage.getItem("ulasim.proxyUrl");
  if (saved) {
    const parsed = JSON.parse(saved);
    customProxyBase = (parsed && parsed.d) || parsed || "";
  }
} catch {}

// Tarayıcıdan doğrudan (CORS ile) çağrılabilen servisler. TKM artık bu kökene CORS izni
// vermediği için proxy üzerinden gider (proxy izin listesinde).
function isDirectCorsHost(url) {
  return url.includes("api.transitous.org");
}

// iOS native: FileExport eklentisi yokken içeriği sistem paylaşım sayfasıyla paylaş.
async function saveFileViaShare(share, { filename, content }) {
  try {
    await share.share({ title: filename, text: content, dialogTitle: filename });
    return { saved: true, cancelled: false, filename };
  } catch {
    // iOS, kullanıcı paylaşım sayfasını kapatınca reddeder; hata değil iptal say.
    return { saved: false, cancelled: true };
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_HTTP_TIMEOUT_MS) {
  const ctrl = new AbortController();
  let timedOut = false;
  const id = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);
  try {
    const r = await fetch(url, { ...options, signal: ctrl.signal });
    return {
      status: r.status,
      text: await r.text(),
      proxyCache: r.headers?.get?.("X-Proxy-Cache") ?? null,
      retryAfter: r.headers?.get?.("Retry-After") ?? null,
    };
  } catch (err) {
    if (timedOut) throw transportError("timeout", err);
    if (isOffline()) throw transportError("offline", err);
    throw transportError(err?.name === "AbortError" ? "abort" : "network", err);
  } finally {
    clearTimeout(id);
  }
}

/**
 * İBB (api.ibb.gov.tr) yurt dışı Cloudflare merkezlerinden gelen bağlantıları kabul etmiyor;
 * Türkiye'deki kullanıcılar ise çoğu zaman Amsterdam gibi bir merkezden karşılanıyor. Bu yüzden
 * tarayıcı önce İBB'ye kullanıcının kendi bağlantısından doğrudan dener. İBB CORS izni vermezse
 * istek hemen düşer; bu oturumda bir daha denenmez ve proxy kullanılır.
 *   "unknown" → doğrudan dene · "ok" → doğrudan çalışıyor · "blocked" → yalnız proxy
 */
let ibbDirect = "unknown";

function isIbbHost(url) {
  try {
    return new URL(url).hostname === "api.ibb.gov.tr";
  } catch {
    return false;
  }
}

/** Testler için: doğrudan İBB denemesinin durumunu sıfırlar ya da okur. */
export function ibbDirectState(next) {
  if (next !== undefined) ibbDirect = next;
  return ibbDirect;
}

async function tryIbbDirect({ url, method, headers, body }, timeoutMs) {
  if (ibbDirect === "blocked") return null;
  try {
    const res = await fetchWithTimeout(url, { method, headers, body: body != null ? body : undefined, mode: "cors" }, timeoutMs);
    if (res.status >= 200 && res.status < 500) {
      ibbDirect = "ok";
      return res;
    }
    return null;
  } catch (err) {
    // CORS reddi ya da bağlantı kurulamadı: çevrimdışı değilsek bu oturumda doğrudan yol kapalı.
    if (err?.code === "network") ibbDirect = "blocked";
    return null;
  }
}

function proxyRequest(base, { url, method, headers, body }, timeoutMs) {
  return fetchWithTimeout(base ? `${base}/api/proxy` : "./api/proxy", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, method, headers, body }),
  }, timeoutMs);
}

export const Bridge = {
  get runtime() {
    if (typeof window === "undefined") return "node";
    if (window.Capacitor?.isNativePlatform?.()) return "capacitor";
    return "web";
  },

  setProxyUrl(url) {
    customProxyBase = String(url || "").trim().replace(/\/+$/, "");
    proxyMissing = null;
  },

  getProxyUrl() {
    return customProxyBase;
  },

  async http({ url, method = "GET", headers = {}, body = null, forceProxy = false, timeoutMs = DEFAULT_HTTP_TIMEOUT_MS }) {
    const rt = Bridge.runtime;

    if (rt === "capacitor" && !forceProxy) {
      const capHttp = window.Capacitor?.Plugins?.CapacitorHttp;
      if (capHttp && typeof capHttp.request === "function") {
        try {
          const r = await capHttp.request({
            url,
            method,
            headers: {
              "User-Agent": nativeUserAgent(),
              ...headers,
            },
            data: body != null ? body : undefined,
            responseType: "text",
            connectTimeout: Math.min(20000, timeoutMs),
            readTimeout: timeoutMs,
          });
          return {
            status: r.status,
            text: typeof r.data === "string" ? r.data : JSON.stringify(r.data),
          };
        } catch {
          // Doğrudan istek düştü: özel proxy yoksa varsayılan proxy yedeği kullanılır.
          return proxyRequest(customProxyBase || DEFAULT_PROXY_BASE, { url, method, headers, body }, timeoutMs);
        }
      }
    }

    // Web / Node / PWA
    if (rt === "node") {
      return fetchWithTimeout(url, {
        method,
        headers: { "User-Agent": "IstanbulUlasim/5.0", ...headers },
        body: body != null ? body : undefined,
      }, timeoutMs);
    }
    if (!forceProxy && isDirectCorsHost(url)) {
      return fetchWithTimeout(url, { method, headers, body: body != null ? body : undefined }, timeoutMs);
    }

    // Yerel uygulamada göreli "./api/proxy" yoktur (WebView yalnız paketlenmiş dosyaları sunar);
    // CapacitorHttp eklentisi eksikse de varsayılan proxy kullanılır.
    const proxyBase = customProxyBase || (rt === "capacitor" ? DEFAULT_PROXY_BASE : "");
    if (!customProxyBase && isProxyMissing()) throw noProxyError();

    // Web: İBB'ye önce kullanıcının kendi bağlantısından doğrudan (özel proxy ayarlanmamışsa).
    if (!forceProxy && !customProxyBase && rt === "web" && isIbbHost(url)) {
      const direct = await tryIbbDirect({ url, method, headers, body }, timeoutMs);
      if (direct) return direct;
    }

    const res = await proxyRequest(proxyBase, { url, method, headers, body }, timeoutMs);
    if ((res.status === 404 || res.status === 405) && !customProxyBase) {
      // Kalıcı mandal değil: birkaç istek ya da kısa bir süre sonra proxy yeniden denenir.
      proxyMissing = { at: Date.now(), skips: 0 };
      throw noProxyError();
    }
    return res;
  },

  async location() {
    const rt = Bridge.runtime;
    if (rt === "capacitor") {
      try {
        const { Geolocation } = await import("@capacitor/geolocation");
        await Geolocation.requestPermissions().catch(() => {});
        const p = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 15000 });
        return { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy };
      } catch {
        // fallback to web geolocation below
      }
    }
    return new Promise((res, rej) => {
      if (typeof navigator === "undefined" || !navigator.geolocation) {
        return rej(new Error("Konum servisi desteklenmiyor"));
      }
      navigator.geolocation.getCurrentPosition(
        (p) => res({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }),
        // code korunur: 1 = PERMISSION_DENIED (Yakınımda izin uyarısı bunu kullanır)
        (e) => rej(Object.assign(new Error(e.message || "Konum alınamadı"), { code: e.code })),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 15000 }
      );
    });
  },

  // Android owns JourneyEngine-compatible progress and notification delivery for this session.
  // Start from a visible user action. The legs are in travel order and include both endpoints.
  async startJourney({ legs, alertStops = 1 } = {}) {
    return (await androidJourney()?.start({ legs, alertStops })) ?? unsupportedJourney();
  },

  async getJourneyState() {
    return (await androidJourney()?.getState()) ?? unsupportedJourney();
  },

  async cancelJourney() {
    return (await androidJourney()?.cancel()) ?? unsupportedJourney();
  },

  async onJourneyState(listener) {
    return (await androidJourney()?.addListener("journeyState", listener)) ?? { remove: async () => {} };
  },

  async saveFile({ filename, content, mimeType = "application/json;charset=utf-8" } = {}) {
    if (typeof content !== "string" || !filename) {
      const err = new Error("Geçersiz dosya verisi");
      err.code = "invalid-args";
      throw err;
    }

    const rt = Bridge.runtime;
    if (rt === "capacitor") {
      const fileExport = window.Capacitor?.Plugins?.FileExport;
      if (fileExport && typeof fileExport.saveJson === "function") {
        const cleanMime = String(mimeType || "application/json").split(";")[0].trim() || "application/json";
        const result = await fileExport.saveJson({ filename, content, mimeType: cleanMime });
        if (result?.cancelled === true) {
          return { saved: false, cancelled: true };
        }
        if (result?.saved === true) {
          const bytes = result.bytes != null ? Number(result.bytes) : null;
          if (bytes != null && (!Number.isFinite(bytes) || bytes <= 0)) {
            const err = new Error("Dosya içeriği yazılamadı");
            err.code = "write-failed";
            throw err;
          }
          return {
            saved: true,
            cancelled: false,
            uri: result.uri || "",
            filename: result.filename || filename,
            bytes,
          };
        }
        const err = new Error("Dosya kaydedilemedi");
        err.code = "write-failed";
        throw err;
      }

      // Yerel FileExport eklentisi yok.
      // Android davranışı korunur: hata ver.
      if (!isIosNative()) {
        const err = new Error("Yerel dosya kaydetme köprüsü kullanılamıyor");
        err.code = "export-unavailable";
        throw err;
      }

      // iOS: FileExport eklentisi yoksa share yoluna düş; Share yoksa web indirmeye düş (aşağıda).
      const share = window.Capacitor?.Plugins?.Share;
      if (share && typeof share.share === "function") {
        return saveFileViaShare(share, { filename, content });
      }
    }

    if (typeof document === "undefined" || typeof Blob === "undefined") {
      const err = new Error("Dosya indirme bu ortamda desteklenmiyor");
      err.code = "export-unavailable";
      throw err;
    }

    const blob = new Blob([content], { type: mimeType });
    const urlApi = typeof URL !== "undefined" ? URL : globalThis.URL;
    const url = urlApi?.createObjectURL?.(blob);
    if (!url) {
      const err = new Error("object-url-unavailable");
      err.code = "export-unavailable";
      throw err;
    }

    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.rel = "noopener";
    if (link.style) link.style.display = "none";
    document.body?.appendChild?.(link);
    try {
      link.click();
    } finally {
      link.remove?.();
      const timer = setTimeout(() => urlApi.revokeObjectURL?.(url), 1000);
      timer?.unref?.();
    }
    return { saved: true, cancelled: false, filename };
  },

  async openUrl(url) {
    window.open(url, "_blank", "noopener");
    return true;
  },

  async call(kind, args = {}) {
    if (kind === "http") return Bridge.http(args);
    if (kind === "location") return Bridge.location();
    if (kind === "saveFile") return Bridge.saveFile(args);
    if (kind === "startJourney") return Bridge.startJourney(args);
    if (kind === "getJourneyState") return Bridge.getJourneyState();
    if (kind === "cancelJourney") return Bridge.cancelJourney();
    if (kind === "open") return Bridge.openUrl(args.url);
    throw new Error("Bilinmeyen istek: " + kind);
  },
};
