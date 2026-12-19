/**
 * Canlı konum: izin verildikten sonra konumu sürekli izler (yalnız uygulama ekrandayken), mavi noktayı
 * ve baktığın yönü günceller. Konum düğmesine basınca harita seni takip eder; haritayı sürükleyince bırakır.
 */
import { Bridge } from "../core/bridge.js";
import { Core } from "../core/geo.js";
import { createPositionFilter } from "../core/positionFilter.js";
import { hareketYonu, sonYon, yonDinle } from "../core/heading.js";

const LISTE_YENILE_M = 60;
const KOTU_DOGRULUK_M = 150;
const IYI_OLCUM_OMRU_MS = 12_000;

export function createLiveLocation({ S, mc, onMoved, izle = Bridge.watchLocation, izinVar = Bridge.locationGranted, doc = globalThis.document, pusula = yonDinle, now = Date.now }) {
  let dur = null;
  let izinli = false;
  let takip = false;
  let sonListe = null;
  let sonIyi = 0;
  const suzgec = createPositionFilter();

  function konum(p) {
    if (!p || !Core.gecerliKonum(p)) return;
    const acc = Number.isFinite(p.acc) ? p.acc : 50;
    // Kaba (baz istasyonu) ölçüm, az önceki iyi GPS ölçümünü ezmesin.
    if (acc > KOTU_DOGRULUK_M && now() - sonIyi < IYI_OLCUM_OMRU_MS) return;
    if (acc <= KOTU_DOGRULUK_M) sonIyi = now();
    const yer = suzgec.next({ ...p, acc }, now());
    const kimildadi = !S.ben || Core.mesafe(S.ben, yer) > 0.3;
    S.ben = { ...yer, acc, ...(Number.isFinite(p.yon) && { yon: p.yon }) };
    mc.benCiz?.();
    if (Number.isFinite(p.yon)) hareketYonu(p.yon);
    mc.benYon?.(sonYon());
    if (takip && kimildadi) mc.beniOrtala?.({ kayarak: true });
    if (!sonListe) sonListe = S.ben;
    else if (Core.mesafe(sonListe, S.ben) >= LISTE_YENILE_M) {
      sonListe = S.ben;
      onMoved?.(S.ben);
    }
  }

  /** Uygulamaya dönünce: izin ya da telefonun konumu bu arada açılmış olabilir. */
  async function don() {
    ayarla();
    if (izinli || doc?.hidden) return;
    izinli = await izinVar().catch(() => false);
    ayarla();
  }

  function ayarla() {
    const iste = izinli && !doc?.hidden;
    if (iste && !dur) dur = izle(konum);
    else if (!iste && dur) {
      dur();
      dur = null;
    }
  }

  return {
    async start() {
      doc?.addEventListener?.("visibilitychange", () => void don());
      mc.map.on?.("trackingchange", (e) => {
        if (e?.active) takip = false;
      });
      mc.map.on?.("dragstart", () => {
        takip = false;
      });
      mc.map.on?.("locationgranted", () => {
        izinli = true;
        ayarla();
      });
      pusula((yon) => mc.benYon?.(yon));
      // İzin penceresi burada açılmaz: yalnız daha önce verilmişse kendiliğinden başlar.
      await don();
    },
    follow(on = true, { zoom } = {}) {
      takip = Boolean(on);
      if (takip && S.ben) mc.beniOrtala?.({ zoom });
    },
    isFollowing: () => takip,
    isWatching: () => Boolean(dur),
    konum,
  };
}
