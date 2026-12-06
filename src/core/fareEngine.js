import { DEFAULT_TARIFE, validateTarife } from "./fareData.js";
import { evaluateFreshness } from "./openData.js";

const CARD_TYPES = ["tam", "ogrenci", "ogrenci30", "sosyal"];

let activeTarife = structuredClone(DEFAULT_TARIFE);

function round2(n) {
  return Math.round(n * 100) / 100;
}

function normCardType(kartTipi) {
  return CARD_TYPES.includes(kartTipi) ? kartTipi : "tam";
}

function minuteInDay(dk) {
  if (!Number.isFinite(dk)) return null;
  return ((dk % 1440) + 1440) % 1440;
}

function isInWindow(dk, startDk, endDk) {
  const m = minuteInDay(dk);
  if (m == null) return false;
  if (startDk <= endDk) return m >= startDk && m < endDk;
  return m >= startDk || m < endDk;
}

function normalizeName(s) {
  return String(s || "")
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function cardValue(obj, kartTipi, fallbackTam) {
  const direct = obj?.[kartTipi];
  if (Number.isFinite(direct)) return direct;
  if (kartTipi === "tam" && Number.isFinite(fallbackTam)) return fallbackTam;
  return Number.isFinite(obj?.tam) ? obj.tam : null;
}

function allCardsFromRow(row) {
  return {
    tam: round2(cardValue(row, "tam") ?? 0),
    ogrenci: round2(cardValue(row, "ogrenci") ?? 0),
    ogrenci30: round2(cardValue(row, "ogrenci30") ?? 0),
    sosyal: round2(cardValue(row, "sosyal") ?? 0),
  };
}

/**
 * Sets the active runtime tariff after validation. Returns the validation result.
 * @param {object} rawTarife
 * @param {{ now?: number, maxAgeDays?: number }} [options]
 */
export function setActiveTarife(rawTarife, options = {}) {
  const checked = validateTarife(rawTarife, { ...options, allowFallback: true });
  activeTarife = checked.tarife || structuredClone(DEFAULT_TARIFE);
  return checked;
}

export function getActiveTarife() {
  return activeTarife;
}

export function resetActiveTarife() {
  activeTarife = structuredClone(DEFAULT_TARIFE);
  return activeTarife;
}

/**
 * Computes Metrobüs distance-based fare, exit refund (iade), and Mavi Kart pass consumption.
 * Verified rules (2026-07-20 IETT announcement):
 *  - 9 stop tiers (1 .. 34-43+)
 *  - Entry charges max tier (34-43+); exit refund machine returns difference within 120 min
 *  - 01:00-06:00 flat max tier (40+ stops), no refund
 *  - Mavi Kart: 1 pass for 1-3 stops, 2 passes for 4+ stops
 */
export function hesaplaMetrobusUcreti(durakSayisi, { tarife = activeTarife, kartTipi = "tam", saatDk = null } = {}) {
  const card = normCardType(kartTipi);
  const mb = tarife?.metrobus || DEFAULT_TARIFE.metrobus;
  const tiers = Array.isArray(mb.kademeler) && mb.kademeler.length ? mb.kademeler : DEFAULT_TARIFE.metrobus.kademeler;
  const stops = Math.max(1, Math.round(Number(durakSayisi) || 1));
  const maxTier = tiers[tiers.length - 1];
  const nightWindow = mb.geceDuzTarife || { baslangicDk: 60, bitisDk: 360 };
  const geceDuz = isInWindow(saatDk, nightWindow.baslangicDk, nightWindow.bitisDk);

  const tier = geceDuz
    ? maxTier
    : tiers.find((t) => stops >= t.minDurak && stops <= t.maxDurak) || maxTier;

  const ucretler = allCardsFromRow(tier);
  const blokajlar = allCardsFromRow(maxTier);
  const blokajTL = blokajlar[card];
  const netUcretTL = ucretler[card];
  const iadeTL = geceDuz ? 0 : round2(Math.max(0, blokajTL - netUcretTL));

  let durum = "verified";
  if (geceDuz) durum = "no_refund_night_flat";
  else if (iadeTL <= 0) durum = "no_refund_max_tier";

  return {
    tur: "mb",
    dogrulandi: Boolean(mb.dogrulandi),
    durakSayisi: stops,
    kademe: tier.minDurak === tier.maxDurak ? String(tier.minDurak) : `${tier.minDurak}-${tier.maxDurak >= 99 ? "43+" : tier.maxDurak}`,
    geceDuzTarife: geceDuz,
    ucretler,
    seciliTL: netUcretTL,
    abonmanGecis: Number.isFinite(tier.abonmanGecis) ? tier.abonmanGecis : (stops <= 3 ? 1 : 2),
    iade: {
      tur: "mb",
      mekanizma: mb.iadeMekanizmasi || "cikis_iade_cihazi",
      dogrulandi: Boolean(mb.dogrulandi),
      durum,
      durakSayisi: stops,
      kademe: tier.minDurak === tier.maxDurak ? String(tier.minDurak) : `${tier.minDurak}-${tier.maxDurak >= 99 ? "43+" : tier.maxDurak}`,
      iadeGerekli: !geceDuz && iadeTL > 0,
      iadeSuresiDk: mb.iadeSuresiDk ?? 120,
      girisBlokeTL: blokajTL,
      netUcretTL,
      iadeTL,
    },
  };
}

/**
 * Computes Marmaray distance-based fare and exit-device refund (iade).
 * Data-driven:
 *  - If `tarife.marmaray.kademeler` contains verified operator tiers, returns exact
 *    `girisBlokeTL`, `netUcretTL`, `iadeTL`, `abonmanGecis`, and `dogrulandi: true`.
 *  - If Marmaray tiers are unverified/missing (default when TCDD is unreachable),
 *    returns `dogrulandi: false`, `durum: "unverified_tariff"`, `iadeTL: null`,
 *    `girisBlokeTL: null`, and does NOT fabricate official TL amounts.
 */
export function hesaplaMarmarayIade(durakSayisi, { tarife = activeTarife, kartTipi = "tam" } = {}) {
  const card = normCardType(kartTipi);
  const mr = tarife?.marmaray || DEFAULT_TARIFE.marmaray;
  const stops = Math.max(1, Math.min(43, Math.round(Number(durakSayisi) || 1)));
  const tiers = Array.isArray(mr.kademeler) ? mr.kademeler : [];

  if (mr.dogrulandi && tiers.length > 0) {
    const maxTier = tiers[tiers.length - 1];
    const tier = tiers.find((t) => stops >= t.minDurak && stops <= t.maxDurak) || maxTier;
    const ucretler = allCardsFromRow(tier);
    const blokajlar = allCardsFromRow(maxTier);
    const blokajTL = blokajlar[card];
    const netUcretTL = ucretler[card];
    const iadeTL = round2(Math.max(0, blokajTL - netUcretTL));
    const kademe = tier.etiket || `${tier.minDurak}-${tier.maxDurak}`;

    return {
      tur: "marmaray",
      dogrulandi: true,
      durum: iadeTL > 0 ? "verified" : "no_refund_max_tier",
      durakSayisi: stops,
      kademe,
      ucretler,
      seciliTL: netUcretTL,
      abonmanGecis: Number.isFinite(tier.abonmanGecis) ? tier.abonmanGecis : null,
      iade: {
        tur: "marmaray",
        mekanizma: mr.iadeMekanizmasi || "cikis_iade_cihazi",
        dogrulandi: true,
        durum: iadeTL > 0 ? "verified" : "no_refund_max_tier",
        durakSayisi: stops,
        kademe,
        iadeGerekli: iadeTL > 0,
        iadeSuresiDk: mr.iadeSuresiDk ?? null,
        girisBlokeTL: blokajTL,
        netUcretTL,
        iadeTL,
      },
    };
  }

  const bands = Array.isArray(mr.kademeAraliklari) && mr.kademeAraliklari.length
    ? mr.kademeAraliklari
    : DEFAULT_TARIFE.marmaray.kademeAraliklari;
  const band = bands.find((b) => stops >= b.minDurak && stops <= b.maxDurak) || bands[bands.length - 1];
  const isMaxBand = band === bands[bands.length - 1];

  return {
    tur: "marmaray",
    dogrulandi: false,
    durum: "unverified_tariff",
    durakSayisi: stops,
    kademe: band.etiket || `${band.minDurak}-${band.maxDurak}`,
    ucretler: null,
    seciliTL: null,
    abonmanGecis: null,
    uyari: "marmaray_tarife_dogrulanamadi",
    iade: {
      tur: "marmaray",
      mekanizma: mr.iadeMekanizmasi || "cikis_iade_cihazi",
      dogrulandi: false,
      durum: "unverified_tariff",
      durakSayisi: stops,
      kademe: band.etiket || `${band.minDurak}-${band.maxDurak}`,
      iadeGerekli: !isMaxBand,
      iadeSuresiDk: mr.iadeSuresiDk ?? null,
      girisBlokeTL: null,
      netUcretTL: null,
      iadeTL: null,
    },
  };
}

/**
 * Matches a ferry leg to the verified Şehir Hatları tariff table.
 */
export function eslestirVapurHatti(leg, tarife = activeTarife) {
  const vapur = tarife?.vapur || DEFAULT_TARIFE.vapur;
  const hatlar = Array.isArray(vapur.hatlar) ? vapur.hatlar : [];
  const text = normalizeName([leg?.hat, leg?.from?.ad, leg?.to?.ad].filter(Boolean).join(" "));

  if (text.includes("adalar") || text.includes("buyukada") || text.includes("heybeliada") || text.includes("burgazada") || text.includes("kinaliada")) {
    const adalar = hatlar.find((h) => h.adalar || h.anahtar === "adalar");
    if (adalar) return adalar;
  }

  for (const h of hatlar) {
    if (h.adalar) continue;
    const tokens = normalizeName(h.ad).split(" ").filter((t) => t.length >= 3 && t !== "hatti");
    if (tokens.length >= 2 && tokens.every((t) => text.includes(t))) {
      return h;
    }
  }

  if (text.includes("halic")) {
    const halic = hatlar.find((h) => h.anahtar.includes("halic"));
    if (halic) return halic;
  }
  if (text.includes("bogaz")) {
    const bogaz = hatlar.find((h) => h.anahtar.includes("bogaz"));
    if (bogaz) return bogaz;
  }

  return vapur.varsayilanHat || DEFAULT_TARIFE.vapur.varsayilanHat;
}

/**
 * Computes Şehir Hatları ferry fare, transfer discount, night 2x rule, and Mavi Kart limit.
 */
export function hesaplaVapurUcreti(
  leg,
  { tarife = activeTarife, kartTipi = "tam", aktarmaSira = 0, kisisellestirilmis = true, saatDk = null, aktarmaSuresiAsildi = false } = {}
) {
  const card = normCardType(kartTipi);
  const vapur = tarife?.vapur || DEFAULT_TARIFE.vapur;
  const hat = eslestirVapurHatti(leg, tarife);
  const geceWindow = vapur.geceTarife || { baslangicDk: 30, bitisDk: 330, carpan: 2, aktarmaIndirimiYok: true };
  const gece = isInWindow(saatDk, geceWindow.baslangicDk, geceWindow.bitisDk);
  const aktarmaUygun =
    aktarmaSira > 0 &&
    !aktarmaSuresiAsildi &&
    kisisellestirilmis &&
    !hat.adalar &&
    !(gece && geceWindow.aktarmaIndirimiYok) &&
    Array.isArray(vapur.aktarma) &&
    vapur.aktarma.length > 0;

  let ucretler;
  if (aktarmaUygun) {
    const idx = Math.min(aktarmaSira, vapur.aktarma.length) - 1;
    ucretler = allCardsFromRow(vapur.aktarma[idx]);
  } else {
    const base = allCardsFromRow(hat);
    const carpan = gece ? (geceWindow.carpan || 2) : 1;
    ucretler = {
      tam: round2(base.tam * carpan),
      ogrenci: round2(base.ogrenci * carpan),
      ogrenci30: round2(base.ogrenci30 * carpan),
      sosyal: round2(base.sosyal * carpan),
    };
  }

  return {
    tur: "vapur",
    dogrulandi: Boolean(vapur.dogrulandi),
    eslesenHat: hat.ad,
    adalar: Boolean(hat.adalar),
    geceTarifesi: gece,
    aktarmaIndirimiUygulandi: aktarmaUygun,
    ucretler,
    seciliTL: ucretler[card],
    abonmanGecis: Number.isFinite(hat.abonmanGecis) ? hat.abonmanGecis : 1,
  };
}

/**
 * Computes full data-driven fare, transfer, Mavi Kart subscription, and Metrobüs/Marmaray
 * refund breakdown for a route.
 *
 * Backward-compatible with `Plan.ucretHesapla(route)` -> `{ tamTL, ogrenciTL, ... }`.
 * @param {object} route
 * @param {{
 *   tarife?: object,
 *   kartTipi?: "tam"|"ogrenci"|"ogrenci30"|"sosyal"|null, // null → tam (seçim yok)
 *   kisisellestirilmis?: boolean,
 *   saatDk?: number | null,
 *   now?: number,
 * }} [options]
 */
export function hesaplaRotaUcreti(
  route,
  { tarife = activeTarife, kartTipi = "tam", kisisellestirilmis = true, saatDk = null, now = Date.now() } = {}
) {
  const card = normCardType(kartTipi);
  const checked = validateTarife(tarife, { now, allowFallback: true });
  const active = checked.tarife || DEFAULT_TARIFE;
  const freshness = evaluateFreshness(active.meta?.guncellemeTarihi || active.meta?.yururlukTarihi, {
    now,
    maxAgeDays: active.meta?.maxYasGun ?? 365,
  });

  const bacaklar = Array.isArray(route?.bacaklar) ? route.bacaklar : [];
  const transit = bacaklar.filter((b) => b && b.tur && b.tur !== "yuru" && b.tur !== "dis");

  const emptyTotals = { tam: 0, ogrenci: 0, ogrenci30: 0, sosyal: 0 };
  const aylikTarife = active.abonman?.aylik || DEFAULT_TARIFE.abonman.aylik;

  if (!transit.length) {
    return {
      tamTL: 0,
      ogrenciTL: 0,
      ucretsizAktarma: false,
      kartTipi: card,
      seciliTL: 0,
      toplamlar: { ...emptyTotals },
      dogrulanmisToplamlar: { ...emptyTotals },
      aktarmaSayisi: 0,
      aktarmaSuresiAsildi: false,
      abonman: {
        uygulanabilir: true,
        toplamGecis: 0,
        dogrulanmisGecis: 0,
        eksikBacakSayisi: 0,
        aylikTarife,
        tahminiBirimMaliyetTL: { tam: 0, ogrenci: 0, ogrenci30: null, sosyal: 0 },
      },
      iade: {
        gerekli: false,
        toplamBlokeTL: 0,
        toplamIadeTL: 0,
        dogrulandi: true,
        kalemler: [],
      },
      marmarayIade: {
        var: false,
        dogrulandi: true,
        durum: "none",
        iadeGerekli: false,
        girisBlokeTL: null,
        netUcretTL: null,
        iadeTL: null,
        iadeSuresiDk: null,
        kalemler: [],
      },
      bacaklar: [],
      tarifeMeta: {
        yururlukTarihi: active.meta?.yururlukTarihi || null,
        kararNo: active.meta?.kararNo || null,
        durum: freshness.durum,
        yasGun: freshness.yasGun,
        dogrulandi: true,
        tahmini: false,
        uyarilar: freshness.bayat ? ["stale_tariff"] : [],
      },
    };
  }

  const toplamlar = { ...emptyTotals };
  const dogrulanmisToplamlar = { ...emptyTotals };
  const uyarilar = new Set();
  if (freshness.bayat) uyarilar.add("stale_tariff");
  if (!checked.ok) {
    for (const w of checked.warnings) uyarilar.add(w);
  }

  const bacakDetay = [];
  const iadeKalemleri = [];
  const marmarayKalemleri = [];

  const transferWindowDk = active.aktarma?.sureDk ?? 120;
  const maxAktarma = active.aktarma?.maxAktarma ?? 5;
  const standartAktarma = active.aktarma?.standart || DEFAULT_TARIFE.aktarma.standart;
  const standartTaban = allCardsFromRow(active.standart || DEFAULT_TARIFE.standart);

  let chainStartDk = null;
  let aktarmaZincirSira = 0; // number of eligible previous boardings in current 120-min transfer chain
  let aktarmaSayisi = 0;
  let aktarmaSuresiAsildi = false;
  let dogrulanmisGecis = 0;
  let eksikAbonmanBacak = 0;
  let tumBacaklarDogrulandi = true;
  let tahminiKullanildi = false;

  const defaultRouteSaat = Number.isFinite(saatDk) ? saatDk : (Number.isFinite(route?.kalkis) ? route.kalkis : null);

  for (let idx = 0; idx < transit.length; idx++) {
    const b = transit[idx];
    const legSaat = Number.isFinite(b.kalkis) ? b.kalkis : defaultRouteSaat;
    const stops = Math.max(1, Number(b.durakSayisi) || (b.j != null && b.i != null ? Math.abs(b.j - b.i) : 6));

    // Evaluate 120-minute transfer chain window
    let gecenDk = null;
    if (chainStartDk != null && Number.isFinite(legSaat)) {
      gecenDk = legSaat - chainStartDk;
      if (gecenDk > transferWindowDk) {
        aktarmaSuresiAsildi = true;
        aktarmaZincirSira = 0;
        chainStartDk = legSaat;
      }
    } else if (chainStartDk == null && Number.isFinite(legSaat)) {
      chainStartDk = legSaat;
    }

    if (b.tur === "marmaray") {
      const mr = hesaplaMarmarayIade(stops, { tarife: active, kartTipi: card });
      iadeKalemleri.push({ ...mr.iade, hat: b.hat || "Marmaray" });
      marmarayKalemleri.push({ ...mr.iade, hat: b.hat || "Marmaray" });

      if (mr.dogrulandi && mr.ucretler) {
        for (const k of CARD_TYPES) {
          toplamlar[k] += mr.ucretler[k];
          dogrulanmisToplamlar[k] += mr.ucretler[k];
        }
        if (Number.isFinite(mr.abonmanGecis)) dogrulanmisGecis += mr.abonmanGecis;
        else eksikAbonmanBacak++;

        bacakDetay.push({
          tur: "marmaray",
          hat: b.hat || "Marmaray",
          durakSayisi: stops,
          kademe: mr.kademe,
          aktarmaSira: 0,
          aktarmaIndirimi: false,
          dogrulandi: true,
          tahmini: false,
          ucretler: mr.ucretler,
          seciliTL: mr.ucretler[card],
          abonmanGecis: mr.abonmanGecis,
          iade: mr.iade,
        });
      } else {
        // Honest fallback floor for ranking compatibility only; never marked verified
        tumBacaklarDogrulandi = false;
        tahminiKullanildi = true;
        eksikAbonmanBacak++;
        uyarilar.add("marmaray_tarife_dogrulanamadi");
        for (const k of CARD_TYPES) {
          toplamlar[k] += standartTaban[k];
        }
        bacakDetay.push({
          tur: "marmaray",
          hat: b.hat || "Marmaray",
          durakSayisi: stops,
          kademe: mr.kademe,
          aktarmaSira: 0,
          aktarmaIndirimi: false,
          dogrulandi: false,
          tahmini: true,
          ucretler: null,
          tabanTahminTL: standartTaban[card],
          seciliTL: null,
          abonmanGecis: null,
          iade: mr.iade,
        });
      }
      // Marmaray does not receive or count as a standard İBB discounted transfer
      continue;
    }

    if (b.tur === "mb") {
      // Official IETT rule: NO transfer discount INTO Metrobüs; YES transfer discount FROM Metrobüs
      const mb = hesaplaMetrobusUcreti(stops, { tarife: active, kartTipi: card, saatDk: legSaat });
      iadeKalemleri.push({ ...mb.iade, hat: b.hat || "Metrobüs" });

      for (const k of CARD_TYPES) {
        toplamlar[k] += mb.ucretler[k];
        dogrulanmisToplamlar[k] += mb.ucretler[k];
      }
      dogrulanmisGecis += mb.abonmanGecis;

      bacakDetay.push({
        tur: "mb",
        hat: b.hat || "Metrobüs",
        durakSayisi: stops,
        kademe: mb.kademe,
        geceDuzTarife: mb.geceDuzTarife,
        aktarmaSira: 0,
        aktarmaIndirimi: false,
        dogrulandi: mb.dogrulandi,
        tahmini: false,
        ucretler: mb.ucretler,
        seciliTL: mb.ucretler[card],
        abonmanGecis: mb.abonmanGecis,
        iade: mb.iade,
      });

      if (active.metrobus?.aktarmaCikisIndirimi !== false) {
        aktarmaZincirSira = Math.min(maxAktarma, aktarmaZincirSira + 1);
      }
      continue;
    }

    if (b.tur === "vapur") {
      const vp = hesaplaVapurUcreti(b, {
        tarife: active,
        kartTipi: card,
        aktarmaSira: aktarmaZincirSira,
        kisisellestirilmis,
        saatDk: legSaat,
        aktarmaSuresiAsildi: gecenDk != null && gecenDk > (active.vapur?.aktarmaSuresiDk ?? transferWindowDk),
      });

      for (const k of CARD_TYPES) {
        toplamlar[k] += vp.ucretler[k];
        dogrulanmisToplamlar[k] += vp.ucretler[k];
      }
      dogrulanmisGecis += vp.abonmanGecis;
      if (vp.aktarmaIndirimiUygulandi) aktarmaSayisi++;

      bacakDetay.push({
        tur: "vapur",
        hat: b.hat || vp.eslesenHat,
        eslesenHat: vp.eslesenHat,
        adalar: vp.adalar,
        geceTarifesi: vp.geceTarifesi,
        aktarmaSira: vp.aktarmaIndirimiUygulandi ? aktarmaZincirSira : 0,
        aktarmaIndirimi: vp.aktarmaIndirimiUygulandi,
        dogrulandi: vp.dogrulandi,
        tahmini: false,
        ucretler: vp.ucretler,
        seciliTL: vp.ucretler[card],
        abonmanGecis: vp.abonmanGecis,
      });

      if (!vp.adalar) {
        aktarmaZincirSira = Math.min(maxAktarma, aktarmaZincirSira + 1);
      }
      continue;
    }

    // Standard İETT / Metro / Tramvay / Füniküler / Teleferik leg
    const eligibleTransfer =
      aktarmaZincirSira > 0 &&
      aktarmaZincirSira <= maxAktarma &&
      (kisisellestirilmis || !active.aktarma?.kisisellestirmeGerekli);

    let legFares;
    if (eligibleTransfer) {
      const row = standartAktarma[Math.min(aktarmaZincirSira, standartAktarma.length) - 1];
      legFares = allCardsFromRow(row);
      aktarmaSayisi++;
    } else {
      legFares = { ...standartTaban };
    }

    for (const k of CARD_TYPES) {
      toplamlar[k] += legFares[k];
      dogrulanmisToplamlar[k] += legFares[k];
    }
    dogrulanmisGecis += active.abonman?.gecisLimitleri?.standart ?? 1;

    bacakDetay.push({
      tur: b.tur,
      hat: b.hat || "",
      durakSayisi: stops,
      aktarmaSira: eligibleTransfer ? aktarmaZincirSira : 0,
      aktarmaIndirimi: eligibleTransfer,
      dogrulandi: Boolean(active.standart?.dogrulandi),
      tahmini: false,
      ucretler: legFares,
      seciliTL: legFares[card],
      abonmanGecis: active.abonman?.gecisLimitleri?.standart ?? 1,
    });

    aktarmaZincirSira = Math.min(maxAktarma, aktarmaZincirSira + 1);
  }

  for (const k of CARD_TYPES) {
    toplamlar[k] = round2(toplamlar[k]);
    dogrulanmisToplamlar[k] = round2(dogrulanmisToplamlar[k]);
  }

  // Subscription (Mavi Kart) summary
  const toplamGecis = eksikAbonmanBacak === 0 ? dogrulanmisGecis : null;
  const calcUnit = (tierObj) => {
    if (toplamGecis == null || !tierObj || !Number.isFinite(tierObj.ucret) || !Number.isFinite(tierObj.gecis) || tierObj.gecis <= 0) {
      return null;
    }
    return round2((tierObj.ucret / tierObj.gecis) * toplamGecis);
  };

  // Refund summary (Metrobüs + Marmaray)
  const iadeDogrulandi = iadeKalemleri.every((k) => k.dogrulandi);
  const toplamBlokeTL = iadeDogrulandi
    ? round2(iadeKalemleri.reduce((s, k) => s + (k.girisBlokeTL || 0), 0))
    : null;
  const toplamIadeTL = iadeDogrulandi
    ? round2(iadeKalemleri.reduce((s, k) => s + (k.iadeTL || 0), 0))
    : null;

  // Dedicated Marmaray refund summary
  const mrVar = marmarayKalemleri.length > 0;
  const mrDogrulandi = mrVar ? marmarayKalemleri.every((k) => k.dogrulandi) : true;
  const mrGerekli = marmarayKalemleri.some((k) => k.iadeGerekli);
  let mrDurum = "none";
  if (mrVar) {
    if (!mrDogrulandi) mrDurum = "unverified_tariff";
    else mrDurum = mrGerekli ? "verified" : "no_refund_max_tier";
  }

  return {
    tamTL: toplamlar.tam,
    ogrenciTL: toplamlar.ogrenci,
    ucretsizAktarma: false,
    kartTipi: card,
    seciliTL: toplamlar[card],
    toplamlar,
    dogrulanmisToplamlar,
    aktarmaSayisi,
    aktarmaSuresiAsildi,
    abonman: {
      uygulanabilir: eksikAbonmanBacak === 0,
      toplamGecis,
      dogrulanmisGecis,
      eksikBacakSayisi: eksikAbonmanBacak,
      aylikTarife,
      tahminiBirimMaliyetTL: {
        tam: calcUnit(aylikTarife.tam),
        ogrenci: calcUnit(aylikTarife.ogrenci),
        ogrenci30: calcUnit(aylikTarife.ogrenci30),
        sosyal: calcUnit(aylikTarife.sosyal),
      },
    },
    iade: {
      gerekli: iadeKalemleri.some((k) => k.iadeGerekli),
      toplamBlokeTL,
      toplamIadeTL,
      dogrulandi: iadeDogrulandi,
      kalemler: iadeKalemleri,
    },
    marmarayIade: {
      var: mrVar,
      dogrulandi: mrDogrulandi,
      durum: mrDurum,
      iadeGerekli: mrGerekli,
      girisBlokeTL: mrVar && mrDogrulandi ? round2(marmarayKalemleri.reduce((s, k) => s + (k.girisBlokeTL || 0), 0)) : null,
      netUcretTL: mrVar && mrDogrulandi ? round2(marmarayKalemleri.reduce((s, k) => s + (k.netUcretTL || 0), 0)) : null,
      iadeTL: mrVar && mrDogrulandi ? round2(marmarayKalemleri.reduce((s, k) => s + (k.iadeTL || 0), 0)) : null,
      iadeSuresiDk: mrVar ? (marmarayKalemleri[0].iadeSuresiDk ?? null) : null,
      kalemler: marmarayKalemleri,
    },
    bacaklar: bacakDetay,
    tarifeMeta: {
      yururlukTarihi: active.meta?.yururlukTarihi || null,
      kararNo: active.meta?.kararNo || null,
      durum: freshness.durum,
      yasGun: freshness.yasGun,
      dogrulandi: tumBacaklarDogrulandi && checked.ok,
      tahmini: tahminiKullanildi,
      uyarilar: [...uyarilar],
    },
  };
}

export const FareEngine = {
  hesaplaRotaUcreti,
  hesaplaMetrobusUcreti,
  hesaplaMarmarayIade,
  hesaplaVapurUcreti,
  eslestirVapurHatti,
  setActiveTarife,
  getActiveTarife,
  resetActiveTarife,
};
