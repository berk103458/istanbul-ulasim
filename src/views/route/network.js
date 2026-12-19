/**
 * Rota ağı durumu: temel/otobüs/vapur ağ verisinin indirilip kurulması (AG),
 * hat sefer saatleri önbelleği (SEFER) ve planlama zamanı bağlamı (PLAN_ZAMAN).
 * Bu durumun tek sahibi burasıdır; diğer rota modülleri aynı nesneleri referansla alır.
 * `rotaBul` döngüsel bağımlılık olduğu için kabuktan geç bağlanan fonksiyon olarak verilir.
 */
import { Zaman } from "../../core/time.js";
import { API, seferGunTablosu } from "../../core/api.js";
import { Plan } from "../../core/router.js";
import { RouteEngine } from "../../engines/routeEngine.js";
import { GUVENILIR_OFSET_DK } from "../../core/scheduledArrivals.js";

export function createRouteNetwork({ S, callbacks, rotaBul }) {
  const AG = { temel: null, otobus: null, vapur: null, kurulma: 0, saatDilimi: null, indirme: null };
  const SEFER = new Map();
  const PLAN_ZAMAN = { gunTipi: null, canli: true, tabanMs: 0, tabanDk: 0 };

  let agYukleniyor = null;

  const gunTipiPlan = () => PLAN_ZAMAN.gunTipi || Zaman.gunTipi();
  const seferAl = (hat) => SEFER.get(gunTipiPlan() + "|" + hat);
  let gunTablosuOnbellek = null;
  /** Gömülü İETT tarifesinin planlanan gün tipi için tablosu (rota motoru beklemeyi bundan hesaplar). */
  function gunTablosu() {
    if (!AG.sefer) return undefined;
    const g = gunTipiPlan();
    if (gunTablosuOnbellek?.g !== g || gunTablosuOnbellek.veri !== AG.sefer) {
      gunTablosuOnbellek = { g, veri: AG.sefer, tablo: seferGunTablosu(AG.sefer, g) };
    }
    return gunTablosuOnbellek.tablo;
  }

  /**
   * Binişten sonraki tarifeli kalkışlar (biniş durağına göre, gün dakikası). Yalnız İETT bacağında ve
   * durağın sefere göre dakikası biliniyorsa; canlı araçta aynı seferin tarife saati tekrar yazılmasın
   * diye biraz daha geniş aralık bırakılır. Birden çok hatla binilebilen bacakta (15T / 15) boş döner:
   * tek hattın saatleri sıradaki aracı olduğundan geç gösterirdi.
   */
  function sonrakiKalkislar(b, adet = 2) {
    if (!b?.iett || b.ekHat?.length || !(b.desenOfset <= GUVENILIR_OFSET_DK) || !Number.isFinite(b.kalkis)) return [];
    const l = seferAl(b.hat)?.[b.yon] || gunTablosu()?.[b.hat]?.[b.yon] || [];
    const enAz = b.kalkis + (b.kaynak === "canlı" ? 5 : 1);
    return l
      .map((k) => k + b.desenOfset)
      .map((v) => (v < b.kalkis - 720 ? v + 1440 : v))
      .filter((v) => v >= enAz)
      .sort((x, y) => x - y)
      .slice(0, adet);
  }

  const isoDk = (iso) => {
    const d = new Date(iso);
    const z = PLAN_ZAMAN.tabanMs ? PLAN_ZAMAN : { tabanMs: Date.now(), tabanDk: Zaman.simdi() + new Date().getSeconds() / 60 };
    return z.tabanDk + (d - z.tabanMs) / 60000;
  };

  async function agKur(opts = {}) {
    const s = new Date();
    const dilim = Math.floor((s.getHours() * 60 + s.getMinutes()) / 30);
    const payload = { ...(AG.temel || {}), otobus: AG.otobus, vapur: AG.vapur || [], seferler: gunTablosu(), ...opts };
    if (typeof RouteEngine?.initGraph === "function") {
      try {
        const res = await RouteEngine.initGraph(payload);
        if (res?.stopLinesIndex) S.stopLinesIndex = res.stopLinesIndex;
        S.agReady = true;
      } catch {
        S.ag = Plan.kur(payload);
      }
    } else {
      S.ag = Plan.kur(payload);
    }
    if (S.ag?.duraklar && !S.stopLinesIndex && typeof Plan.buildStopLinesIndex === "function") {
      S.stopLinesIndex = Plan.buildStopLinesIndex(S.ag);
    }
    AG.kurulma = Date.now();
    AG.saatDilimi = dilim;
    return S.ag || { workerReady: true };
  }

  function agHazirla() {
    if (agYukleniyor) {
      return agYukleniyor.then(async () => {
        const s = new Date();
        if (Math.floor((s.getHours() * 60 + s.getMinutes()) / 30) !== AG.saatDilimi) await agKur();
        return S.ag;
      });
    }
    agYukleniyor = (async () => {
      [AG.temel, AG.sefer] = await Promise.all([API.ag.temel(), API.ag.sefer().catch(() => null)]);
      await agKur();
      API.vapur
        .tumu()
        .then(async (v) => {
          AG.vapur = v;
          S.agVapur = true;
          await agKur();
          if (S.rota.sonuclar && callbacks.sayfa().tur === "rota") rotaBul(true);
        })
        .catch(() => {});
      AG.indirme = { bitti: 0, toplam: 0 };
      AG.tam = API.ag
        .otobus((bitti, toplam) => {
          AG.indirme = { bitti, toplam };
          if (callbacks.sayfa().tur === "rota") callbacks.panelYenile();
        })
        .then(async (ob) => {
          AG.otobus = ob;
          AG.indirme = null;
          await agKur();
          if (callbacks.sayfa().tur === "rota") {
            if (S.rota.sonuclar) rotaBul(true);
            else callbacks.panelYenile();
          }
        })
        .catch(() => {
          AG.indirme = { hata: true };
        });
      return S.ag;
    })().catch((e) => {
      agYukleniyor = null;
      throw e;
    });
    return agYukleniyor;
  }

  async function seferHazirla(hat) {
    const g = gunTipiPlan();
    const key = g + "|" + hat;
    if (SEFER.has(key)) return;
    try {
      const s = await API.iett.seferler(hat);
      const o = {};
      for (const y of Object.keys(s || {})) {
        o[y] = (s[y][g] || []).map(Zaman.dk).filter((x) => x != null).sort((x, z) => x - z);
      }
      SEFER.set(key, o);
    } catch {
      SEFER.set(key, undefined);
    }
  }

  function seferBekleme(p, i, timeMin) {
    if (!p.iett) return undefined;
    const key = gunTipiPlan() + "|" + p.hat;
    if (!SEFER.has(key)) return undefined;
    const o = SEFER.get(key);
    if (!o) return undefined;
    const l = o[p.yon];
    if (!l || !l.length) return null;
    let en = null;
    for (const k of l) {
      let v = k + p.t[i];
      if (v < timeMin - 720) v += 1440;
      if (v >= timeMin && (en == null || v < en)) en = v;
    }
    return en == null ? null : en - timeMin;
  }

  return { AG, SEFER, PLAN_ZAMAN, gunTipiPlan, seferAl, sonrakiKalkislar, isoDk, agKur, agHazirla, seferHazirla, seferBekleme };
}
