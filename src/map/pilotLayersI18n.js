/**
 * İstanbul Ulaşım — Faz 6C Pilot Harita Katmanları Çift Dilli Metinler (TR / EN)
 *
 * Ortak src/i18n/index.js dosyasına dokunmadan deniz, minibüs ve taksi dolmuş
 * pilot harita bileşeni için bağımsız TR/EN sözlüğü sağlar.
 */
import { getLang } from "../i18n/index.js";

export const PILOT_IBB_LICENSE_URL = "https://data.ibb.gov.tr/license";

export const PILOT_I18N_STRINGS = Object.freeze({
  tr: Object.freeze({
    "pilot.regionLabel": "Pilot harita katmanları",
    "pilot.title": "Pilot Harita Katmanları",
    "pilot.badge": "Pilot · Sadece Geometri",
    "pilot.trigger": "Pilot Katmanlar",
    "pilot.triggerCount": "Pilot Katmanlar ({n})",
    "pilot.triggerAria": "Deniz, minibüs ve taksi dolmuş pilot harita katmanlarını aç veya kapat",
    "pilot.close": "Kapat",
    "pilot.clearAll": "Tümünü Kapat",
    "pilot.retry": "Tekrar Dene",
    "pilot.on": "Açık",
    "pilot.off": "Kapalı",
    "pilot.geometryOnlyNotice":
      "Yalnızca hat ve durak geometrisi gösterilir; sefer saati, canlı araç konumu ve rota üretimi kapalıdır.",
    "pilot.catalogDateCaveat":
      "Katalog dosya tarihi güncel günlük işletme onayını garanti etmez.",
    "pilot.attributionTitle": "Kaynak ve Lisans Atfı",
    "pilot.attributionProvider": "İstanbul Büyükşehir Belediyesi (İBB) Açık Veri Portalı",
    "pilot.attributionLicense": "İstanbul Büyükşehir Belediyesi Açık Veri Lisansı",
    "pilot.attributionNotice":
      "Atıf 4.0 Uluslararası (CC BY 4.0) kapsamında lisanslanan kamu sektörü bilgilerini içerir.",
    "pilot.nonEndorsement": "İBB bu uygulamayı onaylamaz veya desteklemez.",
    "pilot.licenseLinkLabel": "Lisans metni",

    "pilot.layer.deniz.title": "Deniz Hatları ve İskeleleri",
    "pilot.layer.deniz.short": "Deniz",
    "pilot.layer.deniz.desc": "Şehir Hatları, özel motor, arabalı vapur güzergâhları ve iskeleler",

    "pilot.layer.minibus_hatlar.title": "Minibüs Hatları",
    "pilot.layer.minibus_hatlar.short": "Minibüs Hat",
    "pilot.layer.minibus_hatlar.desc": "İBB vektör minibüs güzergâh çizgileri (sadece geometri)",

    "pilot.layer.minibus_duraklar.title": "Minibüs Durakları",
    "pilot.layer.minibus_duraklar.short": "Minibüs Durak",
    "pilot.layer.minibus_duraklar.desc": "İBB minibüs durak noktaları (yakınlaştırdıkça açılır)",

    "pilot.layer.taksi_dolmus.title": "Taksi Dolmuş",
    "pilot.layer.taksi_dolmus.short": "Taksi Dolmuş",
    "pilot.layer.taksi_dolmus.desc": "Taksi dolmuş güzergâhları ve durak noktaları",

    "pilot.status.idle": "Kapalı",
    "pilot.status.loading": "Yükleniyor…",
    "pilot.status.ready": "Hazır",
    "pilot.status.missing": "Pilot veri dosyası eksik veya bulunamadı",
    "pilot.status.unavailable": "Pilot verisine şu an erişilemiyor",
    "pilot.status.corrupt": "Pilot verisi bozuk veya doğrulanamadı",
    "pilot.status.invalidSource": "Kaynak tarih bilgisi geçersiz; katman engellendi",
    "pilot.status.unknownLayer": "Desteklenmeyen pilot katmanı",
    "pilot.status.stale": "Katalog verisi eski ({date}) — saha durumu değişmiş olabilir",
    "pilot.status.degradedMeta": "Kaynak güncelleme tarihi belirsiz; pilot geometri olarak gösteriliyor",
    "pilot.status.emptyViewport": "Bu harita alanında kayıt yok; haritayı kaydırın veya uzaklaştırın",
    "pilot.status.truncatedHint": "Yoğun alan: yakınlaştırdıkça daha fazla hat/durak görünür",
    "pilot.status.dataDate": "Katalog: {date}",

    "pilot.count.routesStops": "Görünür: {visRoutes}/{totalRoutes} hat · {visStops}/{totalStops} durak",
    "pilot.count.routesOnly": "Görünür: {visRoutes}/{totalRoutes} hat",
    "pilot.count.stopsOnly": "Görünür: {visStops}/{totalStops} durak",
    "pilot.count.routesStopsShort": "{visRoutes} hat · {visStops} durak",
    "pilot.count.routesShort": "{visRoutes} hat",
    "pilot.count.stopsShort": "{visStops} durak",

    "pilot.pill.active": "Pilot ({layers}) · {summary} · Sadece geometri · İBB Açık Veri",
    "pilot.pill.loading": "Pilot katman yükleniyor…",
    "pilot.pill.missing": "Pilot verisi eksik ({layers}) · İBB Açık Veri",
    "pilot.pill.stale": "Pilot ({layers}) · Eski veri ({date}) · Sadece geometri · İBB Açık Veri",
    "pilot.pill.empty": "Pilot ({layers}) · Görünür alanda kayıt yok · İBB Açık Veri",

    "pilot.popup.mode.maritime": "Deniz · Pilot Geometri",
    "pilot.popup.mode.minibus": "Minibüs · Pilot Geometri",
    "pilot.popup.mode.taxi_dolmus": "Taksi Dolmuş · Pilot Geometri",
    "pilot.popup.supplementary": "Ek deniz hattı",
    "pilot.popup.lineCode": "Hat kodu: {code}",
    "pilot.popup.variant": "Güzergâh: {variant}",
    "pilot.popup.serviceType": "Tür: {type}",
    "pilot.popup.note": "Açıklama: {note}",
    "pilot.popup.operatorHint": "İsim ipucu (resmi tarife değil): {hint}",
    "pilot.popup.unnamedPier": "İsimsiz İskele",
    "pilot.popup.unnamedStop": "İsimsiz Durak",
    "pilot.popup.unnamedRoute": "İsimsiz Hat",
    "pilot.popup.geometryOnly": "Sadece hat/durak geometrisi · Sefer saati, canlı konum ve rota kapalıdır.",
    "pilot.popup.updated": "Katalog tarihi: {date}",
    "pilot.popup.staleWarn": "Eski katalog verisi ({date}) — sahada değişiklik olabilir.",
    "pilot.popup.attribution": "Kaynak: {provider} · {license}",

    "pilot.cluster.aria": "{layer}: {n} durak kümesi, yakınlaştırmak için etkinleştirin",
    "pilot.stop.aria": "{layer}: {name}",
    "pilot.announce.enabled": "{layer} katmanı açıldı",
    "pilot.announce.disabled": "{layer} katmanı kapatıldı",
    "pilot.announce.cleared": "Tüm pilot katmanlar kapatıldı",
    "pilot.announce.error": "{layer}: {message}",
  }),
  en: Object.freeze({
    "pilot.regionLabel": "Pilot map layers",
    "pilot.title": "Pilot Map Layers",
    "pilot.badge": "Pilot · Geometry Only",
    "pilot.trigger": "Pilot Layers",
    "pilot.triggerCount": "Pilot Layers ({n})",
    "pilot.triggerAria": "Open or close maritime, minibus, and taxi-dolmuş pilot map layers",
    "pilot.close": "Close",
    "pilot.clearAll": "Clear All",
    "pilot.retry": "Retry",
    "pilot.on": "On",
    "pilot.off": "Off",
    "pilot.geometryOnlyNotice":
      "Displays route and stop geometry only; departure schedules, live vehicle tracking, and route planning are disabled.",
    "pilot.catalogDateCaveat":
      "Catalog file dates do not guarantee active daily operation.",
    "pilot.attributionTitle": "Source & License Attribution",
    "pilot.attributionProvider": "Istanbul Metropolitan Municipality (İBB) Open Data Portal",
    "pilot.attributionLicense": "Istanbul Metropolitan Municipality Open Data License",
    "pilot.attributionNotice":
      "Contains public sector information licensed under Attribution 4.0 International (CC BY 4.0).",
    "pilot.nonEndorsement": "İBB does not endorse or sponsor this application.",
    "pilot.licenseLinkLabel": "License terms",

    "pilot.layer.deniz.title": "Maritime Routes & Piers",
    "pilot.layer.deniz.short": "Maritime",
    "pilot.layer.deniz.desc": "Şehir Hatları, private motorboats, car ferry lines, and piers",

    "pilot.layer.minibus_hatlar.title": "Minibus Routes",
    "pilot.layer.minibus_hatlar.short": "Minibus Routes",
    "pilot.layer.minibus_hatlar.desc": "İBB vector minibus route polylines (geometry only)",

    "pilot.layer.minibus_duraklar.title": "Minibus Stops",
    "pilot.layer.minibus_duraklar.short": "Minibus Stops",
    "pilot.layer.minibus_duraklar.desc": "İBB minibus stop points (clusters expand as you zoom in)",

    "pilot.layer.taksi_dolmus.title": "Taxi-Dolmuş",
    "pilot.layer.taksi_dolmus.short": "Taxi-Dolmuş",
    "pilot.layer.taksi_dolmus.desc": "Taxi-dolmuş route geometries and stop locations",

    "pilot.status.idle": "Off",
    "pilot.status.loading": "Loading…",
    "pilot.status.ready": "Ready",
    "pilot.status.missing": "Pilot data file is missing or not found",
    "pilot.status.unavailable": "Pilot data is currently unavailable",
    "pilot.status.corrupt": "Pilot data is corrupt or could not be validated",
    "pilot.status.invalidSource": "Source date metadata is invalid; layer blocked",
    "pilot.status.unknownLayer": "Unsupported pilot layer",
    "pilot.status.stale": "Catalog data is stale ({date}) — field service may have changed",
    "pilot.status.degradedMeta": "Source update date missing; displayed as pilot geometry",
    "pilot.status.emptyViewport": "No features in current map area; pan or zoom out",
    "pilot.status.truncatedHint": "Dense area: zoom in to view more routes and stops",
    "pilot.status.dataDate": "Catalog: {date}",

    "pilot.count.routesStops": "Visible: {visRoutes}/{totalRoutes} routes · {visStops}/{totalStops} stops",
    "pilot.count.routesOnly": "Visible: {visRoutes}/{totalRoutes} routes",
    "pilot.count.stopsOnly": "Visible: {visStops}/{totalStops} stops",
    "pilot.count.routesStopsShort": "{visRoutes} routes · {visStops} stops",
    "pilot.count.routesShort": "{visRoutes} routes",
    "pilot.count.stopsShort": "{visStops} stops",

    "pilot.pill.active": "Pilot ({layers}) · {summary} · Geometry only · İBB Open Data",
    "pilot.pill.loading": "Loading pilot layer…",
    "pilot.pill.missing": "Pilot data missing ({layers}) · İBB Open Data",
    "pilot.pill.stale": "Pilot ({layers}) · Stale data ({date}) · Geometry only · İBB Open Data",
    "pilot.pill.empty": "Pilot ({layers}) · No items in view · İBB Open Data",

    "pilot.popup.mode.maritime": "Maritime · Pilot Geometry",
    "pilot.popup.mode.minibus": "Minibus · Pilot Geometry",
    "pilot.popup.mode.taxi_dolmus": "Taxi-Dolmuş · Pilot Geometry",
    "pilot.popup.supplementary": "Supplementary maritime line",
    "pilot.popup.lineCode": "Line code: {code}",
    "pilot.popup.variant": "Variant: {variant}",
    "pilot.popup.serviceType": "Type: {type}",
    "pilot.popup.note": "Note: {note}",
    "pilot.popup.operatorHint": "Name hint (not official timetable): {hint}",
    "pilot.popup.unnamedPier": "Unnamed Pier",
    "pilot.popup.unnamedStop": "Unnamed Stop",
    "pilot.popup.unnamedRoute": "Unnamed Route",
    "pilot.popup.geometryOnly": "Route/stop geometry only · Schedules, live tracking, and routing are disabled.",
    "pilot.popup.updated": "Catalog date: {date}",
    "pilot.popup.staleWarn": "Stale catalog data ({date}) — field service may have changed.",
    "pilot.popup.attribution": "Source: {provider} · {license}",

    "pilot.cluster.aria": "{layer}: cluster of {n} stops, activate to zoom in",
    "pilot.stop.aria": "{layer}: {name}",
    "pilot.announce.enabled": "{layer} layer enabled",
    "pilot.announce.disabled": "{layer} layer disabled",
    "pilot.announce.cleared": "All pilot layers cleared",
    "pilot.announce.error": "{layer}: {message}",
  }),
});

/**
 * Resolve active language ("tr" | "en") from an explicit override or shared i18n.
 * @param {string|null|undefined} explicitLang
 * @returns {"tr"|"en"}
 */
export function resolvePilotLang(explicitLang) {
  if (explicitLang === "en" || explicitLang === "tr") return explicitLang;
  try {
    return getLang() === "en" ? "en" : "tr";
  } catch {
    return "tr";
  }
}

/**
 * Translate a pilot UI string with `{var}` interpolation.
 * @param {string} key
 * @param {Record<string, string|number>} [vars]
 * @param {"tr"|"en"|null} [lang]
 * @returns {string}
 */
export function tPilot(key, vars = {}, lang = null) {
  const active = resolvePilotLang(lang);
  const dict = PILOT_I18N_STRINGS[active] || PILOT_I18N_STRINGS.tr;
  let text = dict[key] ?? PILOT_I18N_STRINGS.tr[key] ?? key;
  if (vars && typeof vars === "object") {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v ?? ""));
    }
  }
  return text;
}
