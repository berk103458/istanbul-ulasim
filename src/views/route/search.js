/**
 * Rota arama: worker/yerel planlayıcı ve Transitous adaylarını toplar, canlı veriyle
 * inceltir, tekilleştirip puanlar ve sonucu S.rota.sonuclar / S.rota.durum alanlarına yazar.
 * Arama sıra numarası (rotaNo) ve son arama seçenekleri (searchOptions) bu modülün durumudur.
 */
import { Zaman, hizmetGunu } from "../../core/time.js";
import { API } from "../../core/api.js";
import { Plan } from "../../core/router.js";
import { Core } from "../../core/geo.js";
import { t } from "../../i18n/index.js";
import { RouteEngine } from "../../engines/routeEngine.js";
import { hataMesaji } from "../../ui/format.js";
import { withinBudget } from "../../core/budget.js";
import { closedLineCodes } from "../../../shared/lineClosures.js";
import { tercihFiltresi } from "../../core/routePrefs.js";
import { araDurakliRotalar } from "./viaSearch.js";

// Dış servis (Transitous) ve canlı inceltme sonucu bekletmez: kendi ağımız rota bulduysa en çok
// bu kadar beklenir. Hiç aday yoksa Transitous tek kaynak olduğundan daha uzun beklenir.
export const TRANSITOUS_BUTCE_MS = 5000;
export const TRANSITOUS_TEK_KAYNAK_MS = 15000;
export const CANLI_INCELTME_BUTCE_MS = 6000;
export const TARIFE_BUTCE_MS = 5000;

const accessibilityRank = { verified: 0, unknown: 1, blocked: 2 };

/** Rotanın bir ucunun yakınında kapalı hattın durağı var mı ("kapalı hat kullanılmıyor" notu için). */
export function kapaliHatYakinda(ag, kapali, noktalar, yaricapM = 1000) {
  if (!kapali?.size || !ag?.duraklar || !ag.desenDurak) return false;
  return noktalar.some(
    (pt) =>
      pt &&
      Plan.yakinDuraklar(ag, pt, yaricapM, 60).some(([i]) => {
        const dd = ag.desenDurak[i] || [];
        for (let q = 0; q < dd.length; q += 2) if (kapali.has(ag.desenler[dd[q]]?.hat)) return true;
        return false;
      })
  );
}

export function createRouteSearch({ S, mc, callbacks, network, refiner, isAccessibilityPreferred }) {
  const { AG, SEFER, PLAN_ZAMAN, gunTipiPlan, agKur, agHazirla, seferHazirla, seferBekleme } = network;

  /** Yüklü İETT tarifeleri (bugünün gün tipi), çalışana gönderilebilir düz nesne olarak. */
  function seferTablosu() {
    const on = gunTipiPlan() + "|";
    const o = {};
    for (const [k, v] of SEFER) if (k.startsWith(on) && v) o[k.slice(on.length)] = v;
    return o;
  }
  /** Rotalardaki, tarifesi henüz yüklenmemiş İETT hatları. */
  function yeniTarifeHatlari(rotalar) {
    const on = gunTipiPlan() + "|";
    return [...new Set(rotalar.flatMap((r) => r.bacaklar.filter((x) => x.iett).map((x) => x.hat)))].filter((h) => !SEFER.has(on + h));
  }
  const { rotaInceltme, trDonustur } = refiner;

  function durakDizileri(route) {
    for (const leg of route.bacaklar) {
      // These parallel arrays come from the graph's ordered stop sequence.
      if (leg.durakAdlari?.length && leg.durakAdlari.length === leg.yol?.length) {
        leg.stops = leg.yol.map(([lat, lon], i) => ({
          lat, lon, name: leg.durakAdlari[i], id: leg.durakKodlari?.[i],
        }));
      }
    }
  }

  /** Ara duraklı aramanın tek parçası: kendi ağımız ve Transitous adayları, `basla` dakikasından itibaren. */
  async function parcaAra(x, y, basla, { planOpt, gercek, erisilebilir, kapaliBacak }) {
    const hesapla = async () =>
      (await RouteEngine.compute(x, y, basla, { ...planOpt, seferler: seferTablosu() }, 4).catch(() => null))?.sonuc || [];
    const iso = new Date(PLAN_ZAMAN.tabanMs + (basla - PLAN_ZAMAN.tabanDk) * 60_000).toISOString();
    const dis = API.transitous.plan(x, y, iso).then((l) => l.map(trDonustur)).catch(() => []);
    let kendi = await hesapla();
    const yeni = yeniTarifeHatlari(kendi);
    if (yeni.length) {
      await withinBudget(Promise.all(yeni.map(seferHazirla)), TARIFE_BUTCE_MS, undefined);
      kendi = await hesapla();
    }
    const adaylar = kendi
      .concat(await withinBudget(dis, kendi.length ? TRANSITOUS_BUTCE_MS : TRANSITOUS_TEK_KAYNAK_MS, []))
      .filter((r) => r?.bacaklar?.length && !r.bacaklar.some(kapaliBacak) && (!erisilebilir || r.accessibility?.status !== "blocked"));
    await withinBudget(Promise.all(adaylar.map((r) => rotaInceltme(r, basla, gercek()).catch(() => {}))), CANLI_INCELTME_BUTCE_MS, undefined);
    return adaylar
      .filter((r) => !r.gecersiz && r.bacaklar.length)
      .sort((p, q) => p.varis + (p.aktarma || 0) * 12 - (q.varis + (q.aktarma || 0) * 12));
  }

  let rotaNo = 0;
  let searchOptions = {};

  async function rotaBul(sessiz = false) {
    const R = S.rota;
    const no = ++rotaNo;
    const options = sessiz ? searchOptions : (isAccessibilityPreferred() ? { accessible: true } : {});
    searchOptions = options;
    const compareAccess = (x, y) => options.accessible
      ? (accessibilityRank[x.accessibility?.status] ?? 1) - (accessibilityRank[y.accessibility?.status] ?? 1)
      : 0;
    if (!sessiz) {
      // Yeni aramada liste kayıtlı tercihin sıralamasıyla açılır (core/routePrefs.js).
      R.filtre = tercihFiltresi(S.rotaTercih);
      R.tumunuGoster = false;
      R.sonuclar = null;
      R.durum = t("route.calculating");
      callbacks.ciz();
    }
    try {
      let a = R.nereden;
      let b = R.nereye;
      // "Konumum" çözülemezse (izin yok, masaüstü, GPS kapalı) arama hatayla bitmez: o alan boşaltılır,
      // kullanıcıya başlangıcı yazması/seçmesi söylenir. Eskiden her arama "User denied Geolocation" ile
      // "Uygun rota bulunamadı"ya düşüyordu.
      const konumCoz = async () => {
        if (S.ben) return S.ben;
        try {
          return await mc.benimKonum(false);
        } catch {
          return null;
        }
      };
      for (const alan of ["nereden", "nereye"]) {
        if (!R[alan]?.benim) continue;
        const k = await konumCoz();
        if (no !== rotaNo) return;
        if (!k) {
          R[alan] = null;
          R.aktif = alan;
          R.metin = "";
          R.sonuclar = null;
          R.durum = t("route.needLocationOrPlace");
          R.konumYok = true;
          callbacks.ciz(true);
          document.querySelector?.(`#yer_${alan}`)?.focus?.();
          return;
        }
        if (alan === "nereden") a = { ...k, ad: t("route.myLocation") };
        else b = { ...k, ad: t("route.myLocation") };
      }

      if (Core.mesafe(a, b) < 60) {
        R.sonuclar = [];
        R.durum = t("route.samePlace");
        callbacks.ciz();
        return;
      }

      // Geçmiş bir an seçildiyse (ör. dün, bu sabah 03:00) bugünkü tarifeyle o ana plan yapmak yanıltıcıdır:
      // şimdiye göre aranır ve kullanıcıya söylenir.
      const gecmisSecim = Boolean(R.zaman) && new Date(R.zaman).getTime() < Date.now() - 10 * 60e3;
      if (gecmisSecim) R.zaman = null;
      const taban = R.zaman ? new Date(R.zaman) : new Date();
      // Sefer kaydırma (rota detayında Önceki/Sonraki) yakın bir saati de tarifeyle, tam o andan arar.
      const ileri = Boolean(R.zaman) && (Math.abs(taban - Date.now()) > 20 * 60e3 || (R.zamanKesin && taban > Date.now()));
      // İstanbul hizmet günü ve dakikası (cihaz saat diliminden bağımsız; 04:00 öncesi +1440).
      const tabanGun = hizmetGunu(taban);
      const tabanDk = tabanGun?.dakika ?? taban.getHours() * 60 + taban.getMinutes() + (taban.getHours() < 4 ? 1440 : 0);
      PLAN_ZAMAN.gunTipi = Zaman.gunTipi(taban);
      PLAN_ZAMAN.canli = !ileri;
      PLAN_ZAMAN.tabanMs = ileri ? taban.getTime() : Date.now();
      PLAN_ZAMAN.tabanDk = ileri ? tabanDk : Zaman.simdi() + new Date().getSeconds() / 60;

      let ag = await agHazirla();
      if (ileri) {
        ag = await agKur({ saat: tabanDk, gun: tabanGun?.haftaGunu ?? taban.getDay() });
        AG.saatDilimi = null;
      }

      const simdi = () => (ileri ? tabanDk : Zaman.simdi() + new Date().getSeconds() / 60);
      const t0 = simdi();
      const nowISO = taban.toISOString();

      const ara = R.ara && Core.gecerliKonum(R.ara) && Core.mesafe(a, R.ara) >= 60 && Core.mesafe(R.ara, b) >= 60 ? R.ara : null;
      const trDirekt = ara ? null : API.transitous.plan(a, b, nowISO).then((l) => l.map(trDonustur)).catch(() => []);

      // Kapalı hatlar (shared/lineClosures.js) rota motoruna yasak hat olarak verilir; Transitous
      // tarifesi kapanışı bilmediği için dış adaylar aşağıda ayrıca süzülür.
      const kapaliHatlar = closedLineCodes(taban);
      const planOpt = kapaliHatlar.size ? { ...options, yasakHat: new Set([...(options.yasakHat || []), ...kapaliHatlar]) } : options;
      const kapaliBacak = (x) => x.tur !== "yuru" && (kapaliHatlar.has(String(x.hat || "").toUpperCase()) || (x.bacaklar || []).some(kapaliBacak));
      let kapaliElendi = false;

      if (ara) {
        R.durum = t("route.checkingLive");
        if (!sessiz) callbacks.ciz();
        const parca = (x, y, basla) => parcaAra(x, y, basla, { planOpt, gercek: simdi, erisilebilir: options.accessible, kapaliBacak });
        const rotalar = await araDurakliRotalar(a, ara, b, t0, parca);
        if (no !== rotaNo) return;
        rotalar.forEach(durakDizileri);
        R.sonuclar = rotalar.map((r) => ({ ...r, accessibleSearch: options.accessible === true }));
        R.hesaplandi = Date.now();
        R.durum = [ileri ? t("route.futureNotice") : "", gecmisSecim ? t("route.pastTimeNotice") : ""].filter(Boolean).join(" ");
        if (["rota", "rdetay"].includes(callbacks.sayfa().tur)) callbacks.ciz();
        return;
      }

      let sonuc = [];
      let etiketler = null;
      if (typeof RouteEngine?.compute === "function") {
        // Seyrek hatlar (günde birkaç sefer) aralık varsayımıyla kısa görünür: adaylardaki İETT
        // hatlarının tarifesi yüklenip arama tarifeli beklemeyle yinelenir.
        for (let tur = 0; tur < 3; tur++) {
          try {
            const workerRes = await RouteEngine.compute(a, b, t0, { ...planOpt, seferler: seferTablosu() }, 7);
            if (workerRes && Array.isArray(workerRes.sonuc)) {
              sonuc = workerRes.sonuc;
              etiketler = workerRes.etiketler || null;
            }
          } catch {
            sonuc = [];
          }
          const yeni = yeniTarifeHatlari(sonuc);
          if (!yeni.length) break;
          R.durum = t("route.checkingTimetables", { lines: yeni.join(", ") });
          if (!sessiz) callbacks.ciz();
          await withinBudget(Promise.all(yeni.map(seferHazirla)), TARIFE_BUTCE_MS, undefined);
          if (no !== rotaNo) return;
          if (!yeni.some((h) => SEFER.has(gunTipiPlan() + "|" + h))) break;
        }
      }

      if (!sonuc.length && ag?.duraklar) {
        for (let tur = 0; tur < 4; tur++) {
          const localOptions = { ...planOpt, bekleme: seferBekleme };
          ({ sonuc, etiketler } = Plan.alternatifler(ag, a, b, t0, localOptions, 7));
          sonuc = Plan.direkler(ag, a, b, t0, localOptions).concat(sonuc);
          const yeni = yeniTarifeHatlari(sonuc);
          if (!yeni.length) break;
          R.durum = t("route.checkingTimetables", { lines: yeni.join(", ") });
          if (!sessiz) callbacks.ciz();
          await Promise.all(yeni.map(seferHazirla));
          if (no !== rotaNo) return;
        }
      }

      let adaylar = sonuc.slice();
      if (!AG.otobus && ag?.duraklar) {
        const yakinDurak = (pt) => Plan.yakinDuraklar(ag, pt, 8000, 60);
        const uzak = (pt) => Plan.yurume(yakinDurak(pt)[0]?.[1] ?? 1e9) > 10;
        const adaylar3 = (pt, f = () => true) => {
          const g = new Set();
          const o = [];
          for (const [i, m] of yakinDurak(pt)) {
            if (!f(i)) continue;
            const k = Plan.norm(ag.duraklar[i].ad);
            if (g.has(k)) continue;
            g.add(k);
            o.push([i, m]);
            if (o.length >= 3) break;
          }
          return o;
        };
        if (uzak(a)) {
          const tohumlar = (
            await Promise.all(
              adaylar3(a).map(async ([i]) => {
                try {
                  const en = (await withinBudget(API.transitous.plan(a, ag.duraklar[i], nowISO), TRANSITOUS_BUTCE_MS, [])).map(trDonustur).sort((x, y) => x.varis - y.varis)[0];
                  return en ? { durak: i, t: en.varis + 1, bacaklar: en.bacaklar } : null;
                } catch {
                  return null;
                }
              })
            )
          ).filter(Boolean);
          if (tohumlar.length) adaylar.push(...Plan.alternatifler(ag, a, b, t0, { ...planOpt, tohumlar }, 3).sonuc);
        }
        if (uzak(b) && etiketler) {
          const ekler = await Promise.all(
            adaylar3(b, (i) => etiketler.en[i] < Infinity).map(async ([i]) => {
              try {
                const zISO = new Date(Date.now() + (etiketler.zaman[i] - t0) * 60000).toISOString();
                const en = (await withinBudget(API.transitous.plan(ag.duraklar[i], b, zISO), TRANSITOUS_BUTCE_MS, [])).map(trDonustur).sort((x, y) => x.varis - y.varis)[0];
                return en ? Plan.duzenle({ bacaklar: etiketler.zincir(i).concat(en.bacaklar) }, t0, ag) : null;
              } catch {
                return null;
              }
            })
          );
          adaylar.push(...ekler.filter(Boolean));
        }
      }

      adaylar.push(...(await withinBudget(trDirekt, adaylar.length ? TRANSITOUS_BUTCE_MS : TRANSITOUS_TEK_KAYNAK_MS, [])));
      if (no !== rotaNo) return;

      adaylar = adaylar.filter((r) => r?.bacaklar.length && (!options.accessible || r.accessibility?.status !== "blocked"));
      if (kapaliHatlar.size) {
        const once = adaylar.length;
        adaylar = adaylar.filter((r) => !r.bacaklar.some(kapaliBacak));
        kapaliElendi = adaylar.length < once;
      }
      const tekil0 = [];
      const im0 = new Set();
      for (const r of adaylar.sort((x, y) => compareAccess(x, y) || (x.aktarma - y.aktarma) * 15 + x.varis - y.varis)) {
        if (im0.has(r.imza)) continue;
        im0.add(r.imza);
        tekil0.push(r);
        if (tekil0.length >= 12) break;
      }

      R.durum = t("route.checkingLive");
      if (!sessiz) callbacks.ciz();
      // Canlı konum/tarife yavaşsa rota tarife tahminiyle gösterilir (inceltme arka planda biter).
      await withinBudget(Promise.all(tekil0.map((r) => rotaInceltme(r, simdi()).catch(() => {}))), CANLI_INCELTME_BUTCE_MS, undefined);
      if (no !== rotaNo) return;

      tekil0.forEach(durakDizileri);

      const yuruDk = (r) => Plan.yurume(r.yurumeM);
      const cikis = (r) => {
        const iA = r.bacaklar.findIndex((x) => x.tur !== "yuru");
        return iA >= 0 ? r.bacaklar[0].kalkis : r.kalkis;
      };
      const puan = (r) => r.varis + r.aktarma * 12 + (Plan.yurumeMaliyet(yuruDk(r)) - yuruDk(r)) + (r.varis - cikis(r)) * 0.05;
      let gecerli = tekil0.filter((r) => !r.gecersiz).sort((x, y) => compareAccess(x, y) || puan(x) - puan(y));

      const birlesik = new Map();
      for (const r of gecerli) {
        const k = options.accessible ? r.imza : r.bacaklar.filter((x) => x.tur !== "yuru")
          .map((x) => `${x.tur}:${x.from?.ad}>${x.to?.ad}`).join("|");
        const e = birlesik.get(k);
        if (!e) {
          birlesik.set(k, r);
          continue;
        }
        r.bacaklar
          .filter((x) => x.tur !== "yuru")
          .forEach((x, i) => {
            const eb = e.bacaklar.filter((z) => z.tur !== "yuru")[i];
            if (eb && eb.hat !== x.hat) {
              eb.ekHat = eb.ekHat || [];
              if (!eb.ekHat.includes(x.hat)) eb.ekHat.push(x.hat);
            }
          });
      }
      gecerli = [...birlesik.values()];
      const enAzAktarma = gecerli.length ? Math.min(...gecerli.map((r) => r.aktarma)) : 0;
      gecerli = gecerli.filter((r) => r.aktarma <= enAzAktarma + 2);
      const tekil = [];
      for (const r of gecerli) {
        if (tekil.length && puan(r) > puan(tekil[0]) + 90) continue;
        tekil.push(r);
        if (tekil.length >= 8) break;
      }

      const gecersizler = tekil0.filter((r) => r.gecersiz).slice(0, 5);
      R.sonuclar = tekil.concat(gecersizler).map((r) => ({ ...r, accessibleSearch: options.accessible === true }));
      R.hesaplandi = Date.now();
      const geceMi =
        !ileri &&
        tekil.length &&
        tekil.every((r) => {
          const ib = r.bacaklar.find((x) => x.tur !== "yuru");
          return ib && ib.kalkis - r.kalkis > 45;
        });
      R.durum = [
        geceMi ? t("route.nightNotice") : "",
        ileri ? t("route.futureNotice") : "",
        gecmisSecim ? t("route.pastTimeNotice") : "",
        !AG.otobus ? t("route.busGraphDownloading") : "",
        !S.agVapur ? t("route.ferryLoading") : "",
        kapaliElendi || kapaliHatYakinda(ag, kapaliHatlar, [a, b]) ? t("route.closedLinesAvoided", { lines: [...kapaliHatlar].join(", ") }) : "",
      ]
        .filter(Boolean)
        .join(" ");

      if (["rota", "rdetay"].includes(callbacks.sayfa().tur)) callbacks.ciz();
    } catch (e) {
      if (no !== rotaNo) return;
      R.durum = t("route.computeError", { msg: hataMesaji(e) });
      R.sonuclar = [];
      callbacks.ciz();
    }
  }

  return { rotaBul };
}
