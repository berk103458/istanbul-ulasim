/**
 * "İnternet yok" şeridi: hangi bilginin çalışmaya devam ettiğini söyler. Uygulamanın verisi (duraklar, hatlar,
 * tarifeler, rota ağı) paketle gelir; yalnız canlı konum ve duyurular bağlantı ister.
 */
import { t } from "../i18n/index.js";

export function createOfflineStrip({ onChange, win = globalThis.window, doc = globalThis.document, nav = globalThis.navigator }) {
  const el = doc?.querySelector?.("#cevrimdisiSerit");

  function ciz() {
    if (!el) return;
    const yok = nav?.onLine === false;
    el.hidden = !yok;
    if (!yok) return;
    el.querySelector("b").textContent = t("offline.title");
    el.querySelector("span").textContent = t("offline.works");
  }

  return {
    start() {
      ciz();
      for (const tur of ["online", "offline"]) {
        win?.addEventListener?.(tur, () => {
          ciz();
          onChange?.(tur === "online");
        });
      }
    },
    /** Dil değişince yazı yenilenir. */
    refresh: ciz,
  };
}
