import { withinBudget } from "../core/budget.js";
import { API } from "../core/api.js";

export const FERRY_CANCELLATIONS_URL = "https://sehirhatlari.istanbul/tr/iptal-seferler/";
const TKM_URL = "https://tkmservices.ibb.gov.tr/web/api/IntensityMap/v1/CurrentAnnouncement";

const clean = (value) => typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
const identifier = (value) => clean(value) || (Number.isFinite(value) ? String(value) : null);

function coordinate(value, limit) {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  return Number.isFinite(number) && Math.abs(number) <= limit ? number : null;
}

export async function fetchTkmAnnouncements() {
  const parsed = JSON.parse(await API.http(TKM_URL, { strict: true }));
  const rows = Array.isArray(parsed) ? parsed : parsed?.Data;
  if (!Array.isArray(rows)) throw new TypeError("TKM: beklenmeyen duyuru yanıtı");
  return rows;
}

export function normalizeTkmIncident(item) {
  if (!item || typeof item !== "object") return null;
  const [combinedLat, combinedLon] = clean(item.Koordinat).split(",");
  return {
    id: item.ID ?? item.Id ?? item.id,
    baslik: clean(item.BASLIK || item.Baslik || item.Title),
    baslikEn: clean(item.BASLIK_EN || item.BaslikEn || item.BaslikIng || item.TitleEn),
    metin: clean(item.METIN || item.Metin || item.Description),
    metinEn: clean(item.METIN_EN || item.MetinEn || item.MetinIng || item.DescriptionEn),
    lat: coordinate(item.LAT ?? item.LT ?? item.Enlem ?? item.Latitude ?? item.yKoordinat ?? item.lat ?? combinedLat, 90),
    lon: coordinate(item.LON ?? item.LN ?? item.Boylam ?? item.Longitude ?? item.xKoordinat ?? item.lon ?? combinedLon, 180),
    tur: clean(item.TUR || item.Tur || item.Type) || "Olay",
    oncelik: Number(item.ONCELIK ?? item.Oncelik ?? item.Priority ?? 1),
    giris: clean(item.GIRIS_TARIHI || item.GirisTarihi || item.StartDate),
    bitis: clean(item.BITIS_TARIHI || item.BitisTarihi || item.EndDate),
  };
}

function disruptionKind(message, type) {
  const text = `${type} ${message}`.toLocaleLowerCase("tr")
    .normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ı", "i");
  if (/iptal|yapilamayacak|yapilamamakta|gerceklestirilemeyecek/.test(text)) return "cancellation";
  if (/guzergah dis|guzergah degis|alternatif guzergah|ugramayacak/.test(text)) return "reroute";
  if (/kapali|ariza|kesinti|durdurul|mekik/.test(text)) return "interruption";
  if (/gecik|yogun trafik|yavas|aksama/.test(text)) return "delay";
  return "advisory";
}

function normalizeIett(row) {
  const message = clean(row?.mesaj || row?.MESAJ);
  if (!message) return null;
  const lineCode = identifier(row.hatKod || row.hat || row.HATKODU)?.toUpperCase() ?? null;
  return {
    lineCode,
    title: clean(row.hatAdi || row.HAT) || lineCode,
    message,
    kind: disruptionKind(message, clean(row.tip || row.TIP)),
    updatedAt: clean(row.saat || row.GUNCELLEME_SAATI) || null,
  };
}

function normalizeMetro(row) {
  if (row?.IsActive === false) return null;
  const message = clean(row?.metin || row?.Description);
  if (!message) return null;
  const lineCode = clean(row.hat || row.LineName).toUpperCase() || null;
  return {
    lineCode,
    lineId: identifier(row.hatId ?? row.LineId),
    title: lineCode,
    message,
    kind: disruptionKind(message, ""),
    updatedAt: clean(row.saat || row.UpdateDate) || null,
  };
}

function normalizeTkm(row) {
  const incident = normalizeTkmIncident(row);
  const message = incident?.metin || incident?.baslik;
  if (!message) return null;
  return {
    sourceId: identifier(incident.id),
    title: incident.baslik || null,
    message,
    kind: "traffic",
    location: incident.lat != null && incident.lon != null
      ? { lat: incident.lat, lon: incident.lon }
      : null,
    startsAt: incident.giris || null,
    endsAt: incident.bitis || null,
  };
}

const normalizers = { iett: normalizeIett, metro: normalizeMetro, tkm: normalizeTkm };

/** Timestamp strings retain their upstream format. Missing values are null. */
export function normalizeDisruptions(source, rows) {
  if (!Object.hasOwn(normalizers, source) || !Array.isArray(rows)) {
    throw new TypeError("Beklenmeyen kesinti kaynağı veya yanıtı");
  }
  const unique = new Map();
  for (const row of rows) {
    const data = normalizers[source](row);
    if (!data) continue;
    const id = JSON.stringify([source, data.sourceId ??
      [data.lineCode ?? data.lineId ?? data.title, data.message, data.location ?? null]]);
    unique.set(id, {
      id, source, sourceId: null, lineCode: null, lineId: null, location: null,
      updatedAt: null, startsAt: null, endsAt: null, ...data,
    });
  }
  return [...unique.values()];
}

/** Reads all three sources concurrently. Source status is "ok" or "error". */
/** Bir kaynağın en uzun bekleme süresi: yanıt vermeyen kaynak diğerlerini bekletmez. */
export const DISRUPTION_SOURCE_BUDGET_MS = 6000;
const SOURCE_TIMEOUT = Symbol("timeout");

export async function loadDisruptions({ budgetMs = DISRUPTION_SOURCE_BUDGET_MS } = {}) {
  const loaders = {
    iett: () => API.iett.duyurular({ liveOnly: true }),
    metro: () => API.metro.durum({ liveOnly: true }),
    tkm: fetchTkmAnnouncements,
  };
  const sources = {};
  const results = await Promise.all(Object.entries(loaders).map(async ([source, load]) => {
    try {
      const raw = await withinBudget(Promise.resolve().then(load), budgetMs, SOURCE_TIMEOUT);
      if (raw === SOURCE_TIMEOUT) throw new Error(`${source}: zaman aşımı`);
      const items = normalizeDisruptions(source, raw);
      sources[source] = "ok";
      return items;
    } catch {
      sources[source] = "error";
      return [];
    }
  }));
  return { items: results.flat(), sources };
}
