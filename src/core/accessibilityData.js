// Published infrastructure and fleet design. No feed for operational status,
// platform gaps, individual trips, or pedestrian/transfer paths is used here.
const METRO_MAP = "https://metro.istanbul/MetroIstanbulBuzPateni2024/Content/assets/uploaded/%C4%B0stanbul%20Rayl%C4%B1%20Sistemler%20Kontrast%20Harita.pdf";
const T1 = "https://www.metro.istanbul/Hatlarimiz/HatDetay?hat=T1";
const T4 = "https://www.metro.istanbul/Hatlarimiz/HatDetay?hat=T4";
const T5 = "https://metro.istanbul/Hatlarimiz/HatDetay?hat=T5&lang=en";
const METROBUS_LINES = "https://iett.istanbul/icerik/metrobus-hatlari/1000";
const METROBUS_EQUIPMENT = "https://iett.istanbul/icerik/asansor-ve-Yuruyen-Merdiven";

const evidence = (status, source = null) => Object.freeze({ status, source });
const UNKNOWN = evidence("unknown");
const T1_ACCESS = evidence("verified", T1);
const T5_ACCESS = evidence("verified", T5);
const T4_STATION = evidence("verified", T4);
const METRO_STATION = evidence("verified", METRO_MAP);
const NOSTALGIC_STATION = evidence("blocked", METRO_MAP);
const T4_CUMHURIYET = evidence("blocked", T4);
const MB_STATION = evidence("verified", METROBUS_EQUIPMENT);
const MB_BARRIER = evidence("blocked", METROBUS_LINES);

const stationKey = (name) => (name ?? "").toLocaleLowerCase("tr")
  .normalize("NFD").replace(/\p{M}/gu, "").replace(/ı/g, "i").replace(/[^a-z0-9]/g, "");
const stationKeys = (names) => new Set(names.map(stationKey));

// Metro İstanbul lines shown on the contrast map. Other rail operators and
// later lines need their own evidence.
const METRO_LINES = new Set(["M1A", "M1B", "M2", "M3", "M4", "M5", "M6", "M7", "M8", "M9", "F1", "F4", "TF1", "TF2"]);
const MB_BLOCKED = stationKeys([
  "Uzunçayır", "Acıbadem", "Altunizade", "Burhaniye", "Ayvansaray - Eyüp Sultan",
  "Ayvansaray", "Bayrampaşa - Maltepe", "Bayrampaşa", "Merter",
]);
const MB_VERIFIED = stationKeys([
  "Beylikdüzü Son Durak", "Beykent", "Cumhuriyet Mahallesi", "Beylikdüzü Belediye",
  "Beylikdüzü", "Güzelyurt", "Haramidere", "Haramidere Sanayi", "Saadetdere Mahallesi",
  "M. Kemal Paşa", "Cihangir Üniversite Mahallesi", "Avcılar Merkez Üniversite Kampüsü",
  "Şükrübey", "İBB Sosyal Tesisleri", "Cennet Mahallesi", "Florya", "Beşyol",
  "Sefaköy", "Yenibosna", "Şirinevler", "Bahçelievler", "İncirli", "Zeytinburnu",
  "Cevizlibağ", "Şehit Mustafa Cambaz", "Topkapı - Şehit Mustafa Cambaz",
  "Edirnekapı", "Halıcıoğlu", "Okmeydanı", "Darülaceze-Perpa", "Okmeydanı Hastane",
  "Çağlayan", "Zincirlikuyu", "Fikirtepe", "15 Temmuz Şehitler Köprüsü",
]);

export function stationAccessibility(stop, mode) {
  if (typeof stop?.ad !== "string" || !stop.ad.trim()) return UNKNOWN;
  if (mode === "mb") {
    const name = stationKey(stop.ad);
    if (MB_BLOCKED.has(name)) return MB_BARRIER;
    return MB_VERIFIED.has(name) ? MB_STATION : UNKNOWN;
  }
  if (mode === "metro" || mode === "fun" || mode === "tf") {
    return METRO_LINES.has(stop.hat) ? METRO_STATION : UNKNOWN;
  }
  if (mode !== "tram") return UNKNOWN;
  switch (stop.hat) {
    case "T1": return T1_ACCESS;
    case "T5": return T5_ACCESS;
    case "T2":
    case "T3": return NOSTALGIC_STATION;
    case "T4": {
      const name = stationKey(stop.ad);
      return ["cumhuriyet", "cumhuriyetmah", "cumhuriyetmahallesi"].includes(name) ? T4_CUMHURIYET : T4_STATION;
    }
    default: return UNKNOWN;
  }
}

export function vehicleAccessibility(mode, line) {
  // Published low-floor vehicles with matching platforms. Fleet-wide claims
  // that cannot be tied to the service in the routing graph stay unknown.
  if (mode === "tram" && line === "T1") return T1_ACCESS;
  if (mode === "tram" && line === "T5") return T5_ACCESS;
  return UNKNOWN;
}
