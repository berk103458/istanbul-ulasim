// Canlı konum hatalarının sınıflandırılması ve yoklama aralığı hesabı (DOM'suz, saf yardımcılar).

/** Kullanıcıya ayrı metinle gösterilen hata türleri. */
export const LIVE_ERROR_KINDS = Object.freeze(["timeout", "offline", "service_unavailable", "network"]);

/** Retry-After başlığı: saniye sayısı ya da HTTP tarihi. Geçersizse null. */
export function parseRetryAfterSec(value, nowMs = Date.now()) {
  if (value == null || value === "") return null;
  const sec = Number(value);
  if (Number.isFinite(sec)) return sec >= 0 ? Math.ceil(sec) : null;
  const at = Date.parse(String(value));
  return Number.isFinite(at) ? Math.max(0, Math.ceil((at - nowMs) / 1000)) : null;
}

/**
 * Hata nesnesini türe ayırır:
 *   timeout             — istek süresi doldu (istemcide ya da proxy'de); bağlantı sorunu demek değildir
 *   offline             — cihaz çevrimdışı
 *   service_unavailable — sunucu yanıt verdi ama hizmet veremiyor (5xx, devre kesici açık)
 *   network             — diğer her şey (bağlantı kurulamadı, beklenmeyen yanıt)
 */
export function classifyLiveError(err, nowMs = Date.now()) {
  const status = Number(err?.status) || 0;
  const code = String(err?.code || "");
  const message = String(err?.message || err || "");
  let kind = "network";
  if (code === "timeout") kind = "timeout";
  else if (code === "offline") kind = "offline";
  else if (code === "service_unavailable" || status >= 500 || /\b503\b|circuit open/i.test(message)) {
    kind = "service_unavailable";
  }
  return {
    kind,
    status: status || (kind === "service_unavailable" ? 503 : 0),
    retryAfterSec: parseRetryAfterSec(err?.retryAfter, nowMs),
  };
}

/**
 * Bir sonraki canlı yoklamaya kadar beklenecek süre (ms).
 * Başarıda `delaysSn[0]`; art arda hatalarda tablo boyunca üstel geri çekilme. Sunucu Retry-After
 * verdiyse tahmin yerine o kullanılır; normal aralıktan kısa, tablonun son değerinden uzun olamaz.
 */
export function nextLivePollDelayMs(failures, delaysSn, retryAfterSec = null) {
  const baseMs = delaysSn[0] * 1000;
  if (failures <= 0) return baseMs;
  const maxMs = delaysSn[delaysSn.length - 1] * 1000;
  if (retryAfterSec != null) return Math.min(maxMs, Math.max(baseMs, retryAfterSec * 1000));
  return delaysSn[Math.min(failures, delaysSn.length - 1)] * 1000;
}

/**
 * `items` üzerinde `worker`'ı en çok `limit` eşzamanlı istekle çalıştırır; sonuçlar girdi sırasındadır.
 * Çok sayıda hat aynı anda yoklanınca İETT'ye ve proxy devre kesicisine tek seferde yüklenilmez.
 */
export async function runLimited(items, limit, worker) {
  const list = Array.from(items);
  const results = new Array(list.length);
  let next = 0;
  async function drain() {
    while (next < list.length) {
      const index = next++;
      results[index] = await worker(list[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), list.length) }, drain));
  return results;
}
