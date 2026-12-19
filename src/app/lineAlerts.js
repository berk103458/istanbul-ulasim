/**
 * Favori hatlarda arıza/iptal bildirimi (Android): izlenecek hat kodları yerel eklentiye verilir, duyuruları
 * uygulama kapalıyken de telefon kendisi kontrol eder. Favori bilgisi cihazdan çıkmaz.
 */
import { KV } from "../core/storage.js";

const ANAHTAR = "arizaBildirim";
const RAYLI = new Set(["rayli", "tram", "marmaray"]);

const eklenti = () => (globalThis.window?.Capacitor?.getPlatform?.() === "android" ? window.Capacitor.Plugins?.Alerts : null) || null;

/** Favori otobüs hatları ve favori metro/tramvay istasyonlarının hatları. */
export function izlenecekHatlar({ favoriler, favoriDuraklar } = {}) {
  const rayli = (favoriDuraklar || []).filter((d) => RAYLI.has(d?.tur)).map((d) => d.hat);
  return [...new Set([...(favoriler || []), ...rayli].map((h) => String(h || "").trim().toUpperCase()).filter(Boolean))].slice(0, 40);
}

export const arizaBildirimiVar = () => typeof eklenti()?.watchLines === "function";
export const arizaBildirimiAcik = async () => (await KV.get(ANAHTAR)) !== false;

export async function hatlariIzle(favoriler) {
  if (!arizaBildirimiVar()) return;
  await eklenti().watchLines({ lines: (await arizaBildirimiAcik()) ? izlenecekHatlar(favoriler) : [] });
}

export async function arizaBildirimiAyarla(acik, favoriler) {
  await KV.set(ANAHTAR, Boolean(acik));
  await hatlariIzle(favoriler);
}
