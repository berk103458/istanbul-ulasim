/**
 * "Boğaz" listesi: yakındaki iskelelerden sıradaki vapurlar ve en yakın Marmaray istasyonu.
 * Yalnız uygulamayla gelen tarife (public/data/vapur.json) ve Marmaray hesabı kullanılır; canlı istek
 * atmaz, bütün satırlar "Tarife" etiketlidir.
 */
import { API } from "../../core/api.js";
import { Core } from "../../core/geo.js";
import { Plan } from "../../core/router.js";
import { Zaman } from "../../core/time.js";
import { normalizeSearchText } from "../../core/stopDiscovery.js";
import { yonHedefTemizle } from "../../core/stopDirection.js";
import { t } from "../../i18n/index.js";
import { bas } from "../../ui/format.js";

const UFUK_DK = 120;
const ISKELE_SINIRI = 4;
/** Adalar Boğaz geçişi değildir; Vapur listesinde durur. */
const GRUPLAR = new Set(["İstanbul İçi", "Boğaz"]);

const ad = (s) => normalizeSearchText(String(s || "").replace(/\b(iskelesi|iskele|hattı|hatti)\b/giu, "")).trim();

/** Tablonun kalkış iskelesi ve son durağı; başlık satırı yoksa hat adından. */
export function tabloUclari(hatAdi, tablo) {
  const iskele = String(tablo.baslik || "").split("|")[0].trim();
  const sutunlar = (tablo.basliklar || []).find((r) => r.some((c) => ad(c) === ad(iskele))) || [];
  const sutun = Math.max(0, sutunlar.findIndex((c) => ad(c) === ad(iskele)));
  const uclar = String(hatAdi || "").split("-").map((x) => x.trim()).filter(Boolean);
  const hedef = sutunlar.length > 1 ? sutunlar.at(-1) : uclar.filter((u) => ad(u) !== ad(iskele)).at(-1) || "";
  return { iskele, sutun, hedef: bas(hedef.replace(/\s*HATTI$/iu, "")) };
}

/** Bugün geçerli tablolardan iskele başına sıradaki kalkışlar. */
export function vapurKalkislari(paket, simdi) {
  const out = [];
  for (const h of paket?.hatlar || []) {
    if (!GRUPLAR.has(h.grup)) continue;
    for (const tablo of paket.tarifeler?.[h.url] || []) {
      if (!Plan.tabloGunUygun(tablo.not)) continue;
      const { iskele, sutun, hedef } = tabloUclari(h.ad, tablo);
      if (!iskele || !hedef || ad(iskele) === ad(hedef)) continue;
      const yok = Plan.bugunYapilmayanIsaretler(tablo.not);
      const kalkis = (tablo.satirlar || [])
        .filter((r) => !Plan.satirYok(r, yok))
        .map((r) => Zaman.dk(r[sutun]))
        .filter((dk) => dk != null && dk >= simdi && dk - simdi <= UFUK_DK)
        .sort((a, b) => a - b);
      if (kalkis.length) out.push({ iskele, hedef, url: h.url, dk: [...new Set(kalkis)] });
    }
  }
  return out;
}

const uzaklik = (m) => (Number.isFinite(m) ? m : Infinity);

/**
 * @param {{lat:number, lon:number}} ref
 * @param {(m:number) => string} uzakMetni
 */
export async function bogazDuraklari(ref, uzakMetni, { simdi = Zaman.simdi(), api = API } = {}) {
  const [paket, iskeleler, marmaray] = await Promise.all([
    api.vapur.paket().catch(() => null),
    api.iskeleler().catch(() => []),
    api.marmaray.istasyonlar().catch(() => []),
  ]);
  const yer = (iskele) => {
    const aranan = ad(iskele);
    // Aynı adda birden çok iskele olabilir (Kadıköy, Üsküdar): Şehir Hatları'nınki, yoksa ilk eşleşen.
    const es = (iskeleler || []).filter((p) => ad(p.ad).startsWith(aranan));
    return es.find((p) => /şehir hat/iu.test(p.op || "")) || es[0] || null;
  };
  const gruplar = new Map();
  for (const k of vapurKalkislari(paket, simdi)) {
    const key = ad(k.iskele);
    if (!gruplar.has(key)) {
      const p = yer(k.iskele);
      gruplar.set(key, { ad: t("ana.iskele", { ad: bas(k.iskele) }), m: p ? Core.mesafe(ref, p) : null, satirlar: new Map() });
    }
    const satirlar = gruplar.get(key).satirlar;
    const s = satirlar.get(k.hedef) || { hedef: k.hedef, url: k.url, dk: [] };
    s.dk = [...new Set([...s.dk, ...k.dk])].sort((a, b) => a - b);
    satirlar.set(k.hedef, s);
  }
  const duraklar = [...gruplar.values()]
    .sort((a, b) => uzaklik(a.m) - uzaklik(b.m))
    .slice(0, ISKELE_SINIRI)
    .map((g) => ({
      ad: g.ad,
      m: g.m,
      uzak: uzakMetni(g.m),
      satirlar: [...g.satirlar.values()].sort((a, b) => a.dk[0] - b.dk[0]).slice(0, 4).map((s) => ({
        hat: t("nav.vapur"),
        ikon: "vapur",
        renk: "var(--mod-vapur)",
        hedef: s.hedef,
        durak: g.ad,
        uzak: uzakMetni(g.m),
        attrs: `data-vhat="${s.url}"`,
        kalkis: s.dk.slice(0, 2).map((dk) => ({ dk: dk - simdi, kaynak: "tarife" })),
      })),
    }));

  const mr = Core.enYakinIndex(marmaray || [], ref);
  if (mr?.index >= 0) {
    const ist = marmaray[mr.index];
    const satirlar = api.marmaray.saatler(mr.index, simdi).map((y) => ({
      hat: "Marmaray",
      renk: "var(--mod-marmaray)",
      hedef: yonHedefTemizle(y.hedef).replace(/\s*\(.*\)$/u, ""),
      durak: ist.ad,
      uzak: uzakMetni(mr.metre),
      attrs: `data-ist="mr:${ist.ad}"`,
      kalkis: y.saatler.map(Zaman.dk).filter((dk) => dk != null && dk >= simdi).slice(0, 2).map((dk) => ({ dk: dk - simdi, kaynak: "tarife" })),
    })).filter((s) => s.kalkis.length);
    if (satirlar.length) duraklar.push({ ad: ist.ad, m: mr.metre, uzak: uzakMetni(mr.metre), satirlar });
  }
  return duraklar.sort((a, b) => uzaklik(a.m) - uzaklik(b.m));
}
