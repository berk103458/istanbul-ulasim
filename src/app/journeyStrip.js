/**
 * Süren yolculuk şeridi: hangi sekmede olursan ol panelin üstünde sıradaki adımı gösterir ("80 m sonra
 * sola dön", "3 durak sonra in"); dokununca yolculuğa döner. Yalnız Android (takip orada çalışır).
 */
import { Bridge } from "../core/bridge.js";
import { sonYon, yonDinle } from "../core/heading.js";
import { getLang } from "../i18n/index.js";
import { okAcisi, seritYonergesi } from "../engines/walkGuide.js";

export function createJourneyStrip({ sayfa, openJourney, onActive, bridge = Bridge, doc = globalThis.document }) {
  const el = doc?.querySelector?.("#yolculukSerit");
  let metinler = null;
  let durum = null;
  let pusulaBirak = null;

  function ok() {
    const w = durum?.progress?.walk;
    const oge = el?.querySelector?.("[data-serit-ok]");
    const aci = okAcisi(w, sonYon());
    if (!oge) return;
    oge.hidden = aci == null || durum?.gpsStatus === "stale";
    if (aci != null) oge.style.setProperty("--donus", `${aci}deg`);
  }

  function ciz() {
    if (!el) return;
    const y = durum?.status === "active" ? seritYonergesi(durum) : null;
    const acik = Boolean(y && metinler) && sayfa()?.tur !== "rdetay";
    el.hidden = !acik;
    if (acik && !pusulaBirak) pusulaBirak = yonDinle(ok);
    else if (!acik && pusulaBirak) {
      pusulaBirak();
      pusulaBirak = null;
    }
    if (!acik) return;
    const dil = metinler[getLang()] || metinler.tr;
    const yaz = (s) => (s ? String(dil[`journey.${s.key}`] || "").replace(/\{(\w+)\}/g, (a, k) => s.vars?.[k] ?? a) : "");
    // Ekran okuyucu yalnız yazı değişince okur; ok ayrıca döner.
    const bas = el.querySelector("[data-serit-bas]");
    const alt = el.querySelector("[data-serit-alt]");
    if (bas.textContent !== yaz(y.bas)) bas.textContent = yaz(y.bas);
    if (alt.textContent !== yaz(y.alt)) alt.textContent = yaz(y.alt);
    ok();
  }

  async function guncelle(state) {
    durum = state;
    if (state?.status === "active" && !metinler) {
      metinler = (await import("../i18n/journeyLive.js")).JOURNEY_LIVE_STRINGS;
    }
    ciz();
  }

  return {
    async start() {
      if (!el || globalThis.window?.Capacitor?.getPlatform?.() !== "android") return;
      el.addEventListener("click", () => openJourney());
      await bridge.onJourneyState((s) => void guncelle(s));
      const simdiki = await bridge.getJourneyState();
      await guncelle(simdiki);
      if (simdiki?.status === "active") await onActive?.();
    },
    /** Sayfa değişti: rota ayrıntısında şerit gizlenir. */
    refresh: ciz,
    guncelle,
  };
}
