/**
 * Rota adaylarının inceltilmesi: canlı araç/tarife ile gerçek kalkış ve bekleme süreleri,
 * ilk binişin geriye kaydırılması ve Transitous güzergâhlarının iç rota biçimine dönüştürülmesi.
 */
import { Zaman } from "../../core/time.js";
import { Core, polylineCoz } from "../../core/geo.js";
import { API } from "../../core/api.js";
import { Plan } from "../../core/router.js";
import { t } from "../../i18n/index.js";
import { bas, saat, renkKod } from "../../ui/format.js";

export function createRouteRefiner({ S, mc, network }) {
  const { PLAN_ZAMAN, gunTipiPlan, seferAl, isoDk } = network;

  /**
   * Biniş durağının desen içindeki dakika ofseti. Rota grafiği çalışanda kurulduğunda ana iş
   * parçacığında S.ag yoktur; ofset bacağın kendisiyle gelir.
   */
  function desenOfseti(b) {
    if (Number.isFinite(b.desenOfset)) return b.desenOfset;
    const v = S.ag?.desenler?.[b.desen]?.t?.[b.i];
    return Number.isFinite(v) ? v : null;
  }

  async function otobusGelis(hat, yon, durakKod, timeMin, desenOfset, now) {
    const adaylar = [];
    let tarifeVar = false;
    if (PLAN_ZAMAN.canli) {
      try {
        const v = await mc.hatHazirla(hat);
        if (!v.zaman || Date.now() - v.zaman > 25e3) mc.konumIsle(hat, await API.iett.konum(hat));
        const liste = v.duraklar?.[yon] || [];
        const i = liste.findIndex((d) => d.kod === durakKod);
        if (i >= 0) {
          for (const b of v.otobusler || []) {
            if (b.yon !== yon) continue;
            const a = S.arac.get(hat + "/" + b.kapino);
            const p = a ? { ...b, lat: a.gor.lat, lon: a.gor.lon } : b;
            const e = Core.varisTahmini(liste, p, i, mc.aracHizi(hat, b.kapino));
            if (e) adaylar.push({ dk: now + e.dakika, kaynak: "canlı", kapino: b.kapino, durak: e.durakSayisi });
          }
        }
      } catch {
        // ignore live fallback
      }
    }
    try {
      const sf = await API.iett.seferler(hat);
      const l = sf?.[yon]?.[gunTipiPlan()] || [];
      if (l.length) tarifeVar = true;
      for (const s of l) {
        const k = Zaman.dk(s);
        if (k == null) continue;
        let kk = k;
        if (kk + desenOfset < now - 720) kk += 1440;
        if (kk < now - 1 && adaylar.some((x) => x.kaynak === "canlı")) continue;
        adaylar.push({ dk: kk + desenOfset, kaynak: "tarife", ilk: s });
      }
    } catch {
      // ignore
    }
    const uygun = adaylar.filter((x) => x.dk >= timeMin - 0.5).sort((x, y) => x.dk - y.dk);
    if (uygun.length) return uygun[0];
    if (tarifeVar || adaylar.length) return null;
    // Tarifesi ve canlı aracı olmayan hat gece (01:30–05:30) çalışıyor varsayılmaz: tarifeli gece
    // seferleri yukarıda zaten bulunur; tahmini aralık yalnız gündüz için anlamlıdır.
    const gunDk = ((timeMin % 1440) + 1440) % 1440;
    if (gunDk >= 90 && gunDk < 330) return null;
    return { dk: timeMin + Plan.otobusAralik(timeMin) / 2, kaynak: "tahmini" };
  }

  function geriKaydir(r) {
    const l = r.bacaklar;
    const iA = l.findIndex((x) => x.tur !== "yuru");
    if (iA < 0) return;
    const b0 = l[iA];
    const iB = l.findIndex((x, k) => k > iA && x.tur !== "yuru");
    if (iB < 0) return;
    const b1 = l[iB];
    const aradaYuru = l.slice(iA + 1, iB).reduce((acc, x) => acc + (x.varis - x.kalkis), 0);
    const bosluk = b1.kalkis - (b0.varis + aradaYuru);
    if (bosluk < 8 || !b0.iett) return;
    const o = seferAl(b0.hat);
    const ofset = desenOfseti(b0);
    if (!o || ofset == null) return;
    const sure = b0.varis - b0.kalkis;
    let en = null;
    for (const k of o[b0.yon] || []) {
      let v = k + ofset;
      if (v < b0.kalkis - 720) v += 1440;
      if (v >= b0.kalkis && v + sure + aradaYuru <= b1.kalkis - 1 && (en == null || v > en)) en = v;
    }
    if (en == null || en - b0.kalkis < 3) return;
    const fark = en - b0.kalkis;
    b0.kalkis = en;
    b0.varis += fark;
    b0.kaynak = "tarife";
    b0.canli = `${t("common.schedule")} ${saat(en)}`;
    for (let k = 0; k < iA; k++) {
      l[k].kalkis += fark;
      l[k].varis += fark;
    }
    for (let k = iA + 1; k < iB; k++) {
      l[k].kalkis += fark;
      l[k].varis += fark;
    }
    b1.bekleme = Math.max(0, b1.kalkis - (b0.varis + aradaYuru));
    b0.bekleme = 0;
    const ilk = l.find((x) => x.tur !== "yuru");
    r.canli = `${ilk.hat} · ${ilk.canli}`;
  }

  /** `now`: yolculuğun başladığı dakika; `simdi`: gerçek an (canlı araç tahmini ona göredir). */
  async function rotaInceltme(r, now, simdi = now) {
    r.bacaklar = r.bacaklar.filter(
      (b, i, l) => !(b.tur === "yuru" && (b.m || 0) < 40 && (i === 0 || i === l.length - 1) && l.length > 1)
    );
    let curT = now;
    for (const b of r.bacaklar) {
      if ((b.tur === "otobus" || b.tur === "mb") && !b.renk) {
        b.renk = b.tur === "mb" ? "#c83219" : renkKod(b.hat);
      }
      // Collect intermediate stop names if available in S.ag
      if (!b.araDuraklar) {
        const p = b.desen != null ? S.ag?.desenler?.[b.desen] : null;
        if (p) b.araDuraklar = p.d.slice(b.i + 1, b.j).map((idx) => S.ag.duraklar[idx]?.ad).filter(Boolean);
        else if (b.durakAdlari?.length > 2) b.araDuraklar = b.durakAdlari.slice(1, -1);
      }
    }
    r.kalkis = now;
    for (const b of r.bacaklar) {
      const sure = b.varis - b.kalkis;
      if (b.tur === "yuru") {
        b.kalkis = curT;
        curT += sure;
        b.varis = curT;
        continue;
      }
      if (b.iett && b.durakKodlari) {
        const g = await otobusGelis(b.hat, b.yon, b.durakKodlari[0], curT, desenOfseti(b) ?? 0, simdi);
        if (!g) {
          r.gecersiz = t("route.noMoreService", { hat: b.hat });
          return r;
        }
        b.bekleme = Math.max(0, g.dk - curT);
        b.kalkis = g.dk;
        b.varis = g.dk + sure;
        curT = b.varis;
        b.kaynak = g.kaynak;
        b.canli =
          g.kaynak === "canlı"
            ? `${g.kapino} ${t("eta.min", { n: Math.max(0, Math.round(g.dk - simdi)) })}`
            : g.kaynak === "tarife"
            ? `${t("common.schedule")} ${saat(g.dk)}`
            : t("common.schedule");
        continue;
      }
      if (b.kaynak === "transitous") {
        if (b.kalkis < curT - 1) {
          r.gecersiz = t("route.missedTransfer");
          return r;
        }
        b.bekleme = b.kalkis - curT;
        curT = b.varis;
        continue;
      }
      if (b.tur === "vapur") {
        if (b.kalkis < curT - 0.5) {
          r.gecersiz = t("route.missedFerry");
          return r;
        }
        b.bekleme = b.kalkis - curT;
        curT = b.varis;
        continue;
      }
      let bekle = b.bekleme ?? 3;
      if (b.from?.istId && !r._rayliBakildi && PLAN_ZAMAN.canli) {
        r._rayliBakildi = true;
        try {
          const yonler = await API.metro.yonler(b.from.hatId);
          const hedef = Plan.norm(b.yonAd || "");
          const y = yonler.find((x) => {
            const s = Plan.norm(x.ad.split("->").pop());
            return s.startsWith(hedef.slice(0, 5)) || hedef.startsWith(s.slice(0, 5));
          });
          if (y) {
            const tt = await API.metro.saatler(b.from.istId, b.from.hatId, y.id);
            const u = tt.saatler.map(Zaman.dk).find((x) => x != null && x >= curT);
            if (u != null) {
              bekle = u - curT;
              b.canli = `${t("common.schedule")} ${saat(u)}`;
              b.kaynak = "tarife";
            }
          }
        } catch {
          // ignore
        }
      }
      b.bekleme = bekle;
      b.kalkis = curT + bekle;
      b.varis = b.kalkis + sure;
      curT = b.varis;
    }
    r.varis = curT;
    r.sure = curT - now;
    geriKaydir(r);
    const ilk = r.bacaklar.find((x) => x.tur !== "yuru");
    r.canli = ilk?.canli
      ? ilk.kaynak === "canlı"
        ? t("route.liveBusEta", {
            hat: ilk.hat,
            id: ilk.canli.split(" ")[0],
            eta: ilk.canli.split(" ").slice(1).join(" "),
          })
        : `${ilk.hat} · ${ilk.canli}`
      : "";
    return r;
  }

  function trDonustur(it) {
    const tur = { BUS: "otobus", TRAM: "tram", SUBWAY: "metro", METRO: "metro", FERRY: "vapur", WALK: "yuru", COACH: "otobus" };
    const bacaklar = (it.legs || []).map((l) => {
      const mode = tur[l.mode] || "otobus";
      let yol = null;
      try {
        yol = l.legGeometry ? polylineCoz(l.legGeometry.points, l.legGeometry.precision || 7) : null;
      } catch {
        yol = null;
      }
      if (!yol || yol.length < 2) yol = [[l.from.lat, l.from.lon], [l.to.lat, l.to.lon]];
      const m =
        l.distance ||
        yol.reduce((a, p, i) => (i ? a + Core.mesafe({ lat: yol[i - 1][0], lon: yol[i - 1][1] }, { lat: p[0], lon: p[1] }) : 0), 0);
      const mb = mode === "otobus" && /^34[A-Z]{0,2}$/.test(l.routeShortName || "");
      const transitStops = [l.from, ...(l.intermediateStops || []), l.to]
        .map((stop) => ({ lat: stop.lat, lon: stop.lon, name: bas(stop.name), id: stop.stopId }));
      return {
        tur: mb ? "mb" : mode,
        hat: l.routeShortName || "",
        renk: mb ? "#c83219" : mode === "otobus" ? renkKod(l.routeShortName || "") : "#0a56e0",
        headsign: l.headsign,
        from: { ad: bas(l.from.name), lat: l.from.lat, lon: l.from.lon },
        to: { ad: bas(l.to.name), lat: l.to.lat, lon: l.to.lon },
        kalkis: isoDk(l.startTime),
        varis: isoDk(l.endTime),
        durakSayisi: mode === "yuru" ? 0 : (l.intermediateStops || []).length + 1,
        araDuraklar: (l.intermediateStops || []).filter((st) => st?.name).map((st) => bas(st.name)),
        araKonum: (l.intermediateStops || []).filter((st) => st?.name).map((st) => ({ lat: st.lat, lon: st.lon })),
        stops: mode === "yuru" ? undefined : transitStops,
        yol,
        m,
        kaynak: "transitous",
      };
    });
    bacaklar.forEach((b) => {
      if (b.from.ad === "Start" || b.from.ad === "START") b.from.ad = t("route.start");
      if (/^end$/i.test(b.to.ad)) b.to.ad = t("route.destination");
    });
    const r = Plan.duzenle({ bacaklar }, bacaklar[0]?.kalkis ?? Zaman.simdi(), null);
    r.kalkis = Math.min(r.kalkis, bacaklar[0]?.kalkis ?? r.kalkis);
    r.sure = r.varis - Zaman.simdi();
    return r;
  }

  return { rotaInceltme, trDonustur, otobusGelis };
}
