/**
 * Rotanın yürüme bacakları için sokak çizgisi ve dönüşler. Bacak başına bir kez alınır ve bacağa
 * (`b.sokak`) yazılır; alınamazsa bacak düz çizgi kalır. Kısa yürüyüşte (aynı durak) istek atılmaz.
 */
import { yuruyusTarifi } from "../../engines/walkGuide.js";

const EN_AZ_M = 40;
const EN_COK_BACAK = 4;

export async function sokakYolu(a, b, yuru) {
  const y = await yuru(a, b);
  return y ? yuruyusTarifi(y.noktalar, y.sokaklar) : null;
}

/** @returns {Promise<number>} çizgisi bulunan bacak sayısı */
export async function sokakYollari(route, { yuru, mesafe }) {
  const bacaklar = (route?.bacaklar || [])
    .filter((b) => b.tur === "yuru" && b.from && b.to && mesafe(b.from, b.to) >= EN_AZ_M)
    .slice(0, EN_COK_BACAK);
  const sonuc = await Promise.all(bacaklar.map(async (b) => {
    if (b.sokak) return true;
    try {
      const s = await sokakYolu(b.from, b.to, yuru);
      if (s) b.sokak = s;
      return Boolean(s);
    } catch {
      return false;
    }
  }));
  return sonuc.filter(Boolean).length;
}
