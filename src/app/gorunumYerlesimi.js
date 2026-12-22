/**
 * Üç görünüm aynı düğümleri kullanır; yalnız yerleri değişir. İskele ve Peron'da arama ve kısayollar
 * panelin içinde, Harita Öncelikli'de arama haritanın üstünde, kısayollar alt çubuğun üstündedir.
 * Masaüstü yan panelinde hepsi panelin içindedir.
 */
import { SIDE_PANEL_MIN_WIDTH } from "./bottomSheet.js";

let etkin = null;
let dinleniyor = false;

/** Düğümü yalnız yeri değişecekse taşır: gereksiz taşıma odağı ve yazılan metni bozar. */
function tasi(node, parent, before) {
  if (!node || !parent || (node.parentNode === parent && node.nextElementSibling === before)) return;
  parent.insertBefore(node, before);
}

export function yerlesimiUygula(theme = etkin) {
  if (typeof document === "undefined" || !document.querySelector) return;
  etkin = theme;
  const bul = (s) => document.querySelector(s);
  const panel = bul("#panel");
  const icerik = bul("#icerik");
  const arama = bul("#homeHeader");
  const kisayollar = bul("#kisayollar");
  const sema = bul("#semaBtn");
  if (!panel || !icerik || !arama || !kisayollar) return;
  const genis = globalThis.innerWidth >= SIDE_PANEL_MIN_WIDTH;
  const ustte = theme === "harita" && !genis;
  const evIs = bul("#evIs");
  if (ustte) {
    tasi(arama, document.body, panel);
    tasi(kisayollar, document.body, bul("#sekmeler"));
    tasi(evIs, kisayollar, bul("#anaSecim"));
  } else {
    tasi(kisayollar, panel, bul("#altSekmeler"));
    tasi(arama, panel, kisayollar);
    tasi(evIs, bul("#homeSearchRow"), bul("#homeProfile"));
  }
  document.body.style.setProperty("--yarim", String(yarimPay(theme, globalThis.innerHeight)));
  if (ustte) tasi(sema, bul("#homeSearchRow"), null);
  else tasi(sema, bul(".harita-ust-sag"), bul("#katmanBtn"));
  if (!dinleniyor) {
    dinleniyor = true;
    globalThis.addEventListener?.("resize", () => yerlesimiUygula());
  }
}

/**
 * Yarım açık çekmecenin görünen payı. Harita hiçbir görünümde ekranın %35'inden az kalmaz; kısa
 * ekranda en az iki kalkış satırı sığsın diye pay bir piksel tabanına göre büyür.
 */
export function yarimPay(theme = etkin, H = globalThis.innerHeight) {
  const [pay, taban] = theme === "harita" ? [0.46, 384] : theme === "peron" ? [0.62, 440] : [0.57, 440];
  return Math.min(0.64, Math.max(pay, H > 0 ? taban / H : pay));
}
