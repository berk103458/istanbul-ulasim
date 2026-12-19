/**
 * Canlı konum: izin verildikten sonra konumu sürekli izler (yalnız uygulama ekrandayken), mavi noktayı
 * ve baktığın yönü günceller. Konum düğmesine basınca harita seni takip eder; haritayı sürükleyince bırakır.
 */
import { Bridge } from "../core/bridge.js";
import { Core } from "../core/geo.js";
import { createPositionFilter } from "../core/positionFilter.js";
import { hareketYonu, pusulaSon, sonYon, yonDinle } from "../core/heading.js";
import { adimDinle } from "../core/steps.js";

const LISTE_YENILE_M = 60;
const KOTU_DOGRULUK_M = 150;
const IYI_OLCUM_OMRU_MS = 12_000;
const ADIM_M = 0.7;
// Bu hızın üstünde araçtasın: sarsıntı adım sayılmaz.
const ARAC_MS = 3.5;
// GPS bu süre susarsa adımla ilerletme durur (kapalı yerde nokta uzaklaşıp gitmesin).
const ADIM_OMRU_MS = 20_000;
// Yürürken bu yakınlığa inilir: 10 metre ekranda ~45 piksel olur.
const YURUYUS_ZOOM = 19;

export function createLiveLocation({ S, mc, onMoved, izle = Bridge.watchLocation, izinVar = Bridge.locationGranted, doc = globalThis.document, pusula = yonDinle, adimlar = adimDinle, bakis = pusulaSon, now = Date.now }) {
  let dur = null;
  let izinli = false;
  let takip = false;
  let sonListe = null;
  let sonIyi = 0;
  const suzgec = createPositionFilter();
  let adimBirak = null;
  let gps = { at: -Infinity, hiz: 0 };
  let yakinlasti = false;
  // Telefon cepte ya da yan tutuluyorsa pusula yürüdüğün yön değildir: fark GPS yönünden öğrenilir.
  let sapma = 0;

  function izleKamera() {
    if (takip) mc.beniOrtala?.({ kayarak: true });
  }

  function takipAyarla(acik) {
    takip = acik;
    doc?.querySelector?.("#konumBtn")?.classList.toggle("takipte", acik);
  }

  /** Yürümeye başlayınca bir kez yakınlaşır; sonra senin seçtiğin yakınlık korunur. */
  function yuruyuseYaklas() {
    if (!takip || yakinlasti) return;
    yakinlasti = true;
    if (!((mc.map.getZoom?.() ?? YURUYUS_ZOOM) >= YURUYUS_ZOOM - 0.5)) mc.beniOrtala?.({ zoom: YURUYUS_ZOOM, duration: 0.8 });
  }

  /** İki GPS ölçümü arasında her adım noktayı yürüdüğün yöne ilerletir. */
  function adim() {
    const yon = bakis();
    if (yon == null || !S.ben || gps.hiz > ARAC_MS || now() - gps.at > ADIM_OMRU_MS) return;
    const yer = suzgec.step((yon + sapma + 360) % 360, ADIM_M, now());
    if (!yer) return;
    S.ben = { ...S.ben, ...yer };
    mc.benCiz?.();
    yuruyuseYaklas();
    izleKamera();
  }

  function konum(p) {
    if (!p || !Core.gecerliKonum(p)) return;
    const acc = Number.isFinite(p.acc) ? p.acc : 50;
    // Kaba (baz istasyonu) ölçüm, az önceki iyi GPS ölçümünü ezmesin.
    if (acc > KOTU_DOGRULUK_M && now() - sonIyi < IYI_OLCUM_OMRU_MS) return;
    if (acc <= KOTU_DOGRULUK_M) sonIyi = now();
    gps = { at: now(), hiz: Number.isFinite(p.hiz) ? p.hiz : 0 };
    const yon = bakis();
    if (yon != null && Number.isFinite(p.yon) && p.hiz > 0.9 && p.hiz < ARAC_MS && acc <= 20) {
      sapma += ((((p.yon - yon - sapma) % 360) + 540) % 360 - 180) * 0.25;
    }
    const yer = suzgec.next({ ...p, acc }, now());
    const kimildadi = !S.ben || Core.mesafe(S.ben, yer) > 0.3;
    S.ben = { ...yer, acc, ...(Number.isFinite(p.yon) && { yon: p.yon }) };
    mc.benCiz?.();
    if (Number.isFinite(p.yon)) hareketYonu(p.yon);
    mc.benYon?.(sonYon());
    if (gps.hiz > 0.8 && gps.hiz < ARAC_MS) yuruyuseYaklas();
    if (kimildadi) izleKamera();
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
    if (iste && !dur) {
      dur = izle(konum);
      adimBirak = adimlar(adim);
    } else if (!iste && dur) {
      dur();
      adimBirak?.();
      dur = null;
    }
  }

  return {
    async start() {
      doc?.addEventListener?.("visibilitychange", () => void don());
      mc.map.on?.("trackingchange", (e) => {
        if (e?.active) takipAyarla(false);
      });
      // Tek parmakla sürükleme takibi bırakır; iki parmakla yakınlaştırma bırakmaz.
      mc.map.on?.("dragstart", (e) => {
        if (!(e?.originalEvent?.touches?.length > 1)) takipAyarla(false);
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
      yakinlasti = false;
      takipAyarla(Boolean(on));
      if (takip && S.ben) mc.beniOrtala?.({ zoom });
    },
    isFollowing: () => takip,
    isWatching: () => Boolean(dur),
    konum,
  };
}
