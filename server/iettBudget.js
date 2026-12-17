// İETT canlı konum servisi (FiloDurum/SeferGerceklesme.asmx) için istek bütçesi.
//
// İETT Web Servis Kullanım Dokümanı V.1.5, bölüm 6.1: "Bu servise bir saat içerisinde en fazla 100
// kere istek gönderilebilmektedir." Belge sınırın IP, metot ya da kullanıcı başına olduğunu
// söylemiyor; en katı yorum uygulanır: servisin bütün metotları (GetHatOtoKonum, GetFiloAracKonum…)
// ve bütün hatlar toplamda saatte 100'ü geçmez.
//
// Token bucket: kapasite C, saatlik dolum r. Herhangi bir 60 dakikalık pencerede en çok C + r istek
// gidebilir (pencerenin başında dolu kova + pencere boyunca dolan jetonlar). C + r = 95 < 100.
// Not: bütçe süreç (Node sunucusu ya da Cloudflare isolate'i) başınadır; tek çıkış noktası Türkiye
// proxy'sidir. Yeniden başlatma kovayı yeniden doldurur (en çok C ek istek).

export const IETT_LIVE_HOURLY_LIMIT = 100;
export const IETT_LIVE_HOURLY_RATE = 90;
export const IETT_LIVE_BURST = 5;
// Bir hattın tek başına bile bundan sık çekilmesine gerek yok: 3600 / 90 = 40 sn.
export const IETT_LIVE_MIN_INTERVAL_SEC = Math.ceil(3600 / IETT_LIVE_HOURLY_RATE);
// Aralık bundan uzun olamaz; daha çok hat varsa kova sırayla dağıtır.
export const IETT_LIVE_MAX_INTERVAL_SEC = 900;
// Bütçe yetmeyince eski kopya en çok bu kadar gösterilir (araç yaşı kullanıcıya etiketle gösterilir).
export const IETT_LIVE_STALE_SEC = 1800;
// Son bu kadar saniyede istenen hatlar "etkin" sayılır.
export const IETT_DEMAND_WINDOW_SEC = 180;

/** İstek İETT canlı konum servisine mi (bütçeye tabi)? */
export function isIettLiveService(url) {
  try {
    const u = new URL(url);
    return u.hostname.toLowerCase() === "api.ibb.gov.tr" && u.pathname.toLowerCase() === "/iett/filodurum/sefergerceklesme.asmx";
  } catch {
    return false;
  }
}

export class RequestBudget {
  constructor({ perHour = IETT_LIVE_HOURLY_RATE, burst = IETT_LIVE_BURST, now = () => Date.now() } = {}) {
    this.perHour = perHour;
    this.burst = burst;
    this.now = now;
    this.reset();
  }

  reset() {
    this.tokens = this.burst;
    this.updatedAt = this.now();
    this.taken = [];
    this.denied = 0;
    this.demand = new Map();
  }

  _refill() {
    const t = this.now();
    const elapsedSec = Math.max(0, (t - this.updatedAt) / 1000);
    this.tokens = Math.min(this.burst, this.tokens + (elapsedSec * this.perHour) / 3600);
    this.updatedAt = t;
  }

  /** Jeton varsa harcar ve true döner. */
  tryTake() {
    this._refill();
    if (this.tokens >= 1) {
      this.tokens -= 1;
      const t = this.now();
      this.taken.push(t);
      while (this.taken.length && this.taken[0] <= t - 3600_000) this.taken.shift();
      return true;
    }
    this.denied++;
    return false;
  }

  /** Bir sonraki jetona kalan süre (sn, yukarı yuvarlanmış). */
  secondsUntilToken() {
    this._refill();
    if (this.tokens >= 1) return 0;
    return Math.ceil(((1 - this.tokens) * 3600) / this.perHour);
  }

  /** Hangi hat/metotların istendiğini kaydeder (aralık uyarlaması için). */
  noteDemand(key) {
    this.demand.set(key, this.now());
  }

  activeKeys() {
    const cutoff = this.now() - IETT_DEMAND_WINDOW_SEC * 1000;
    let n = 0;
    for (const [key, at] of this.demand) {
      if (at < cutoff) this.demand.delete(key);
      else n++;
    }
    return n;
  }

  /**
   * Bir hattın kopyasının taze sayılacağı süre: etkin hat sayısı arttıkça uzar, böylece bütün
   * hatlar saatlik bütçeyi eşit paylaşır.
   */
  intervalSec() {
    const n = Math.max(1, this.activeKeys());
    const fair = Math.ceil((n * 3600) / this.perHour);
    return Math.min(IETT_LIVE_MAX_INTERVAL_SEC, Math.max(IETT_LIVE_MIN_INTERVAL_SEC, fair));
  }

  /** Son 60 dakikada gerçekten gönderilen istek sayısı (ölçüm/tanı). */
  sentLastHour() {
    const cutoff = this.now() - 3600_000;
    while (this.taken.length && this.taken[0] <= cutoff) this.taken.shift();
    return this.taken.length;
  }

  stats() {
    return {
      limitPerHour: IETT_LIVE_HOURLY_LIMIT,
      ratePerHour: this.perHour,
      burst: this.burst,
      sentLastHour: this.sentLastHour(),
      denied: this.denied,
      activeKeys: this.activeKeys(),
      intervalSec: this.intervalSec(),
    };
  }
}

export const iettLiveBudget = new RequestBudget();

/** Önbellek/talep anahtarı: SOAP metodu + hat kodu (gövdedeki boşluk farkı ayrı hat sayılmasın). */
export function iettDemandKey(body = "") {
  const s = String(body || "");
  const method = /<(Get\w+?)(?:_json|_XML)?[\s>/]/i.exec(s)?.[1] || "?";
  const hat = /<HatKodu>([^<]*)<\/HatKodu>/i.exec(s)?.[1]?.trim() || "";
  return `${method}:${hat}`;
}
