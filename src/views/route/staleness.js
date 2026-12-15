/**
 * Rota sonuçlarının bayatlığı: "Şimdi" ile yapılan arama 10 dakika sonra, ileri tarihli arama
 * seçilen saat geçince geçersizdir (seferler, bekleme ve varış o ana göre hesaplanmıştı).
 */
export const BAYAT_MS = 10 * 60e3;

export function sonucBayatMi(R, now = Date.now()) {
  if (!R?.sonuclar?.length || !Number.isFinite(R.hesaplandi)) return false;
  if (R.zaman) {
    const secilen = new Date(R.zaman).getTime();
    return Number.isFinite(secilen) ? secilen < now - BAYAT_MS : now - R.hesaplandi > BAYAT_MS;
  }
  return now - R.hesaplandi > BAYAT_MS;
}
