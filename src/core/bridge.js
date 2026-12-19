// ---- Birleşik Platform Köprüsü: Capacitor Android / Web Proxy / Node ----
let customProxyBase = "";
// Yerel uygulama için varsayılan yedek proxy; hesap API'sinin CORS köken listesindeki adresle aynıdır.
export const DEFAULT_PROXY_BASE = "https://istanbululasim.org";
export const DEFAULT_HTTP_TIMEOUT_MS = 25000;
const NATIVE_CONNECT_TIMEOUT_MS = 6000;

/**
 * Türkiye'deki proxy: İBB servisleri yurt dışı Cloudflare merkezlerinden gelen bağlantıları kabul
 * etmediği için canlı veri önce buradan istenir. Bu sunucuya ulaşılamazsa (bağlantı hatası,
 * zaman aşımı, sunucu kapalı) bir süre Cloudflare proxy'sine düşülür. Adres derleme zamanında
 * gelir (vite.config.js); Node testlerinde tanımsızdır.
 */
let trProxyBase = typeof __TR_PROXY_BASE__ === "string" ? __TR_PROXY_BASE__.replace(/\/+$/, "") : "";
let trProxyDownUntil = 0;
export const TR_PROXY_RETRY_MS = 60_000;

/** Testler ve tanı için: Türkiye proxy adresini ayarlar (boş: kullanma) ve durumu sıfırlar. */
export function setTrProxyBase(base) {
  trProxyBase = String(base || "").trim().replace(/\/+$/, "");
  trProxyDownUntil = 0;
}
export function trProxyState() {
  return { base: trProxyBase, down: Date.now() < trProxyDownUntil };
}

function trProxyUsable() {
  return Boolean(trProxyBase) && Date.now() >= trProxyDownUntil;
}

/** Yanıt proxy sunucusunun kendisinin çalışmadığını mı gösteriyor (hedef servisin hatası değil)? */
function proxyItselfFailed(res) {
  if (!res || ![502, 503, 504].includes(res.status)) return false;
  // proxyCore hataları JSON gövde taşır ({ error: "upstream_timeout" | "circuit_open" … }): bunlar
  // hedef servisin sorunudur. Ön sunucunun (Caddy) "Bad Gateway" sayfası ise proxy'nin kapalı olduğunu gösterir.
  try {
    return !JSON.parse(res.text)?.error;
  } catch {
    return true;
  }
}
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
const ANDROID_USER_AGENT = "Mozilla/5.0 (Linux; Android 14; Mobile) IstanbulUlasim/4.0 (+https://istanbululasim.org)";
const IOS_USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 IstanbulUlasim/4.0 (+https://istanbululasim.org)";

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
    // KV kaydı { t, d } biçimindedir; boş d ("proxy temizlendi") nesnenin kendisine düşmemeli.
    const value = typeof parsed === "string" ? parsed : parsed?.d;
    customProxyBase = typeof value === "string" ? value.trim().replace(/\/+$/, "") : "";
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
 * Sunucu sağlığı (istemci tarafı): proxy bir hedef sunucuya ulaşamadığını bildirirse (Cloudflare
 * 52x, upstream zaman aşımı, devre açık, bot koruması sayfası) o sunucu "kapalı" sayılır.
 * Kapalıyken istekler 20 sn beklemeden hemen hata verir ve çağıranlar yerel yedeğe düşer.
 * Sunucu, arka planda tekrarlanan bir istek (kullanıcının en son ihtiyaç duyduğu istek) ya da
 * canlı konum isteği başarılı olunca yeniden açılır; kullanıcı hiçbir zaman yoklamayı beklemez.
 * Durum sayfa yenilemesinde de korunur (localStorage, en çok PERSIST_MS). Canlı konum isteği
 * kapıya takılmaz ve sunucuyu kapatmaz (yalnız başarılıysa açar).
 */
const PROBE_EVERY_MS = 30_000;
const CHALLENGE_PROBE_EVERY_MS = 30 * 60_000;
const PERSIST_MS = 10 * 60_000;
const HOST_STATE_KEY = "ulasim.hostDown";
const hostDown = new Map(); // hostname → { since, probeEvery, probeAt, probing, lastReq }

function loadHostState() {
  try {
    const saved = JSON.parse(localStorage.getItem(HOST_STATE_KEY) || "{}");
    const now = Date.now();
    for (const [host, v] of Object.entries(saved)) {
      if (v && Number.isFinite(v.since) && now - v.since < PERSIST_MS) {
        hostDown.set(host, { since: v.since, probeEvery: v.probeEvery || PROBE_EVERY_MS, probeAt: 0, probing: false, lastReq: null });
      }
    }
  } catch {
    // private mode / no storage
  }
}
function saveHostState() {
  try {
    localStorage.setItem(HOST_STATE_KEY, JSON.stringify(Object.fromEntries(
      [...hostDown].map(([h, v]) => [h, { since: v.since, probeEvery: v.probeEvery }]))));
  } catch {
    // private mode / no storage
  }
}
loadHostState();

/**
 * Sağlık takibi servis bazında: alan adı + ilk yol parçası (ör. "api.ibb.gov.tr/iett",
 * "api.ibb.gov.tr/MetroIstanbul"). Aynı alan adındaki farklı servisler birbirini kapatmaz:
 * İETT reddedilince Metro da kesiliyordu.
 */
function serviceOf(url) {
  try {
    const u = new URL(url);
    return `${u.hostname}/${u.pathname.split("/")[1] || ""}`;
  } catch {
    return "";
  }
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/**
 * İETT canlı konum servisi saatte en çok 100 istek kabul ediyor (V.1.5 §6.1; en katı yorum: uygulama
 * geneli). Yerel uygulama bu servise telefondan doğrudan gitmez; istekler bütçeyi tutan proxy'den geçer.
 */
export function isIettLiveUrl(url) {
  try {
    const u = new URL(url);
    return u.hostname === "api.ibb.gov.tr" && u.pathname.toLowerCase() === "/iett/filodurum/sefergerceklesme.asmx";
  } catch {
    return false;
  }
}

function isLivePositionRequest(body) {
  return typeof body === "string" && body.includes("GetHatOtoKonum_json");
}

/** Proxy yanıtı hedef sunucunun erişilemez olduğunu mu söylüyor? "down" | "challenge" | null. */
function unreachableKind(res) {
  const status = res?.status;
  if ([520, 521, 522, 523, 524, 525, 526, 530].includes(status)) return "down";
  const text = typeof res?.text === "string" ? res.text.slice(0, 600) : "";
  if (status === 504) return "down";
  if (status === 502 && /upstream_(timeout|unreachable)/.test(text)) return "down";
  if (status === 503 && /circuit_open/.test(text)) return "down";
  // Cloudflare bot koruması (ör. sehirhatlari.istanbul): proxy hiç geçemez, seyrek dene.
  if (status === 403 && /Just a moment|cf-chl|challenge-platform/i.test(text)) return "challenge";
  return null;
}

function markDown(host, kind = "down") {
  if (!host) return;
  const now = Date.now();
  const prev = hostDown.get(host);
  const probeEvery = kind === "challenge" ? CHALLENGE_PROBE_EVERY_MS : PROBE_EVERY_MS;
  hostDown.set(host, { since: prev?.since ?? now, probeEvery, probeAt: now, probing: false, lastReq: prev?.lastReq ?? null });
  saveHostState();
}

function markUp(host) {
  if (host && hostDown.delete(host)) saveHostState();
}

function hostDownError(host) {
  const e = new Error(`Servis şu an yanıt vermiyor (${host})`);
  e.status = 503;
  e.code = "service_unavailable";
  e.retryAfter = String(Math.ceil(PROBE_EVERY_MS / 1000));
  e.hostDown = true;
  return e;
}

let probeBase = "";

// Yoklama: kullanıcının en son ihtiyaç duyduğu istek arka planda tekrarlanır (kimse beklemez).
function probeHost(host, st) {
  const req = st.lastReq;
  if (!req || st.probing) return;
  st.probing = true;
  st.probeAt = Date.now();
  proxyRequest(probeBase, req, DEFAULT_HTTP_TIMEOUT_MS)
    .then((res) => {
      const kind = unreachableKind(res);
      if (kind) markDown(host, kind);
      else if (res.status < 500) markUp(host);
    }, () => {})
    .finally(() => { st.probing = false; });
}

/** Kapı: sunucu kapalıysa hemen hata; yoklama sırası geldiyse bu isteği arka planda yoklar. */
function gateHost(host, req) {
  const st = hostDown.get(host);
  if (!st) return;
  st.lastReq = req;
  if (Date.now() - st.probeAt >= st.probeEvery) probeHost(host, st);
  throw hostDownError(host);
}

/** Testler ve tanı için: sunucu sağlık durumunu okur ya da sıfırlar. */
export function hostHealth(reset = false) {
  if (reset) {
    hostDown.clear();
    saveHostState();
  }
  return Object.fromEntries([...hostDown].map(([h, v]) => [h, { since: v.since, probeEvery: v.probeEvery }]));
}

/**
 * Aynı anda en fazla PROXY_CONCURRENCY proxy isteği: HTTP/1.1 bağlantılarda tarayıcı aynı
 * sunucuya en fazla 6 bağlantı açar. Yavaş dış servisi bekleyen istekler hepsini işgal edince
 * uygulama kodunun (ör. durak detayı parçası) yüklenmesi bile 20 sn sıraya giriyordu.
 * Zaman aşımı sırada beklemeyi değil, isteğin kendisini kapsar.
 */
export const PROXY_CONCURRENCY = 4;
// Tek bir hedef sunucu yuvaların hepsini tutamaz: yavaş bir servis diğerlerini bekletmesin.
export const PROXY_PER_HOST = 3;
let proxyActive = 0;
const activeByHost = new Map();
const proxyQueue = []; // { host, resolve }

function hostSlotFree(host) {
  return (activeByHost.get(host) || 0) < PROXY_PER_HOST;
}

function takeSlot(host) {
  proxyActive++;
  activeByHost.set(host, (activeByHost.get(host) || 0) + 1);
}

function proxySlot(host) {
  if (proxyActive < PROXY_CONCURRENCY && hostSlotFree(host)) {
    takeSlot(host);
    return Promise.resolve();
  }
  return new Promise((resolve) => proxyQueue.push({ host, resolve }));
}

function releaseProxySlot(host) {
  proxyActive--;
  const n = (activeByHost.get(host) || 1) - 1;
  if (n > 0) activeByHost.set(host, n);
  else activeByHost.delete(host);
  startQueued();
}

function startQueued() {
  // Sıradaki ilk uygun istek (sunucusu yuva sınırında olmayan) başlar.
  while (proxyActive < PROXY_CONCURRENCY) {
    const i = proxyQueue.findIndex((q) => hostSlotFree(q.host));
    if (i < 0) break;
    const [next] = proxyQueue.splice(i, 1);
    takeSlot(next.host);
    next.resolve();
  }
}

/**
 * beforeSend: yuva alınınca, istek gönderilmeden çağrılır (sırada beklerken sunucu kapandıysa
 * hata fırlatır). onSettled(res, err): yuva boşalmadan önce çağrılır; sunucu sağlığı burada
 * güncellenir ki sıradaki istek gönderilmeden önce yeni durumu görsün.
 */
async function proxyRequest(base, { url, method, headers, body }, timeoutMs, { beforeSend, onSettled } = {}) {
  const host = hostOf(url);
  await proxySlot(host);
  try {
    beforeSend?.();
    let res;
    try {
      res = await fetchWithTimeout(base ? `${base}/api/proxy` : "./api/proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, method, headers, body }),
      }, timeoutMs);
    } catch (err) {
      onSettled?.(null, err);
      throw err;
    }
    onSettled?.(res, null);
    return res;
  } finally {
    releaseProxySlot(host);
  }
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

    if (rt === "capacitor" && !forceProxy && !isIettLiveUrl(url)) {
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
            // Doğrudan bağlantı kurulamıyorsa uzun beklemeden proxy yedeğine geçilsin.
            connectTimeout: Math.min(NATIVE_CONNECT_TIMEOUT_MS, timeoutMs),
            readTimeout: timeoutMs,
          });
          return {
            status: r.status,
            text: typeof r.data === "string" ? r.data : JSON.stringify(r.data),
          };
        } catch {
          // Doğrudan istek düştü: özel proxy, yoksa Türkiye proxy'si, o da yoksa varsayılan proxy.
          const req = { url, method, headers, body };
          if (!customProxyBase && trProxyUsable()) {
            try {
              const res = await proxyRequest(trProxyBase, req, timeoutMs);
              if (!proxyItselfFailed(res)) return res;
            } catch {
              // Türkiye proxy'sine ulaşılamadı: varsayılan proxy denenir.
            }
            trProxyDownUntil = Date.now() + TR_PROXY_RETRY_MS;
          }
          return proxyRequest(customProxyBase || DEFAULT_PROXY_BASE, req, timeoutMs);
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

    const host = serviceOf(url);
    const live = isLivePositionRequest(body);
    const req = { url, method, headers, body };
    // Yerel uygulamada da önce Türkiye proxy'si (İETT bütçesini tutan tek çıkış noktası).
    const trFirst = !customProxyBase && (rt === "web" || rt === "capacitor") && trProxyUsable();
    probeBase = trFirst ? trProxyBase : proxyBase;
    if (!live) gateHost(host, req);

    const settled = {
      beforeSend: live ? null : () => gateHost(host, req),
      onSettled: (r, err) => {
        if (err) {
          if (!live && err?.code === "timeout") markDown(host);
          return;
        }
        const kind = unreachableKind(r);
        if (kind && !live) {
          markDown(host, kind);
          const st = hostDown.get(host);
          if (st) st.lastReq = req;
        } else if (!kind && r.status < 500) {
          markUp(host);
        }
      },
    };

    // Web: önce Türkiye proxy'si; sunucunun kendisine ulaşılamazsa Cloudflare proxy'si.
    if (trFirst) {
      let viaTr = null;
      try {
        viaTr = await proxyRequest(trProxyBase, req, timeoutMs, {
          beforeSend: settled.beforeSend,
          onSettled: (r, err) => {
            // Proxy'nin kendisi düştüyse hedef sunucunun sağlığı bu yanıttan değerlendirilmez.
            if (err || proxyItselfFailed(r)) return;
            settled.onSettled(r, null);
          },
        });
      } catch (err) {
        if (err?.hostDown || err?.code === "offline" || err?.code === "abort") throw err;
      }
      if (viaTr && !proxyItselfFailed(viaTr)) return viaTr;
      trProxyDownUntil = Date.now() + TR_PROXY_RETRY_MS;
    }

    const res = await proxyRequest(proxyBase, req, timeoutMs, settled);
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

  /** Konum izni daha önce verilmiş mi (izin penceresi açmaz). */
  async locationGranted() {
    if (Bridge.runtime === "capacitor") {
      const { Geolocation } = await import("@capacitor/geolocation");
      const p = await Geolocation.checkPermissions();
      return p.location === "granted" || p.coarseLocation === "granted";
    }
    if (typeof navigator === "undefined" || !navigator.permissions?.query) return false;
    return (await navigator.permissions.query({ name: "geolocation" })).state === "granted";
  },

  /** Konumu sürekli izler; dönen işlev izlemeyi durdurur. İzin önceden alınmış olmalıdır. */
  watchLocation(onPosition) {
    let durdu = false;
    let birak = null;
    const ver = (p) => {
      if (durdu || !p?.coords) return;
      const c = p.coords;
      onPosition({ lat: c.latitude, lon: c.longitude, acc: c.accuracy, hiz: Number.isFinite(c.speed) ? c.speed : undefined, yon: c.speed > 0.8 && Number.isFinite(c.heading) ? c.heading : undefined });
    };
    const web = () => {
      if (durdu || typeof navigator === "undefined" || !navigator.geolocation?.watchPosition) return;
      const id = navigator.geolocation.watchPosition(ver, () => {}, { enableHighAccuracy: true, maximumAge: 1000, timeout: 30000 });
      birak = () => navigator.geolocation.clearWatch(id);
    };
    if (Bridge.runtime === "capacitor") {
      import("@capacitor/geolocation")
        .then(async ({ Geolocation }) => {
          const id = await Geolocation.watchPosition({
            // interval yazılmazsa eklenti timeout değerini kullanır: nokta 7-30 saniyede bir sıçrıyordu.
            enableHighAccuracy: true, timeout: 30000, maximumAge: 1000, interval: 1000, minimumUpdateInterval: 500,
          }, ver);
          birak = () => void Geolocation.clearWatch({ id }).catch(() => {});
          if (durdu) birak();
        })
        .catch(web);
    } else web();
    return () => {
      durdu = true;
      birak?.();
    };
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

  /** Kullanıcı "Bindim" dedi: Android takibi bu bacağa (ilk durağından) geçer. */
  async boardJourneyLeg(legIndex) {
    return (await androidJourney()?.board({ legIndex })) ?? unsupportedJourney();
  },

  /** Yürüme bacağının sokak çizgisi ve dönüşleri (walkGuide.yuruyusTarifi). */
  async setJourneyWalk({ legIndex, path, turns }) {
    return (await androidJourney()?.setWalk?.({ legIndex, path, turns })) ?? unsupportedJourney();
  },

  /** Beklenen aracın son bilinen varışı: kilit ekranındaki bildirim için. */
  async setJourneyArrival(info) {
    return (await androidJourney()?.setArrival?.(info)) ?? unsupportedJourney();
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
    if (kind === "boardJourneyLeg") return Bridge.boardJourneyLeg(args?.legIndex);
    if (kind === "open") return Bridge.openUrl(args.url);
    throw new Error("Bilinmeyen istek: " + kind);
  },
};
