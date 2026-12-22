/**
 * Ayarlar modalı: görünüm, dil, harita stili/katmanları, sağlayıcı sağlığı, proxy, favori yedeği, önbellek.
 * stopModal.js kabuğu tarafından oluşturulur; modal kabuğu işlevleri açıkça verilir.
 */
// Sürüm derleme zamanında Vite `define` ile gelir (package.json pakete gömülmez); Node
// testlerinde tanımsızdır.
/** Hukuk ve atıf sayfaları (public/, scripts/build-legal-pages.mjs); web ve Capacitor'da aynı kökten açılır. */
/** Transitous kullanıldığı sürece veri kaynakları sayfası görünür olmalı (docs/hukuk/03). */
export const TRANSITOUS_SOURCES_URL = "https://transitous.org/sources/";

export const LEGAL_LINKS = {
  tr: { privacy: "./gizlilik/", terms: "./kullanim-sartlari/", sources: "./kaynaklar/", licenses: "./kaynaklar/lisans-metinleri/" },
  en: { privacy: "./en/privacy/", terms: "./en/terms/", sources: "./en/sources/", licenses: "./en/sources/licenses/" },
};

const APP_VERSION = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "";
import { KV } from "../core/storage.js";
import { exportFavoriteBackup, importFavoriteBackup } from "../state/store.js";
import { applyMapStyle, saveProxyUrl } from "../app/settings.js";
import { iconSvg } from "../ui/icons.js";
import { t, getLang, setLang } from "../i18n/index.js";
import { OFFICIAL_DISCLAIMER } from "../../shared/disclaimer.js";

// İBB Açık Veri Lisansı atıf koşulu: kaynak ve lisans bağlantısı uygulama içinde görünür olmalı.
const IBB_LICENSE_URL = "https://data.ibb.gov.tr/license";
import { DataProvider } from "../engines/dataProvider.js";
import { GoogleMapsService } from "../services/googleMapsService.js";
import { NotificationEngine } from "../engines/notificationEngine.js";
import { izinDurumu, izinIste, izinYenile } from "../core/systemNotify.js";
import { arizaBildirimiAcik, arizaBildirimiAyarla, arizaBildirimiVar } from "../app/lineAlerts.js";
import { esc, raw } from "../ui/html.js";
import { sectionHeader, statusPill } from "../ui/components/index.js";
import { summarizeOpenDataLayer } from "../map/mapController.js";
import {
  backupCounts,
  backupErrorMessage,
  formatBackupFilename,
  readFileText,
  saveJsonBackupFile,
} from "./favoriteBackup.js";

export function createSettingsPanel({ S, mc, callbacks, resolvedStore, renderBox, close, places, openFavoriteFolders }) {
  function renderHealthRows(health, gmaps) {
    const providers = [
      { key: "iett", label: "İETT" },
      { key: "metro", label: "Metro İstanbul" },
      { key: "tkm", label: "İBB Trafik (TKM)" },
      { key: "vapur", label: "Şehir Hatları / Vapur" },
      { key: "ispark", label: "İSPARK" },
      { key: "transitous", label: "Transitous / MOTIS" },
      { key: "sse", label: "SSE Live Stream" },
    ];

    const badge = (status) => {
      if (status === "ok" || status === "healthy" || status === true) {
        return `${statusPill({ kind: "canli", text: t("settings.statusOk") })}`;
      }
      if (status === "degraded" || status === "warn" || status === "fallback") {
        return `${statusPill({ kind: "uyari", text: t("settings.statusWarn") })}`;
      }
      if (status === "unconfigured") {
        return `<span class="durum-rozet soluk">${esc(t("settings.statusUnconfigured"))}</span>`;
      }
      return `${statusPill({ kind: "hata", text: t("settings.statusDown") })}`;
    };

    const rows = providers.map((p) => {
      const info = health?.[p.key] || health?.providers?.[p.key];
      const st = info?.status ?? (info?.ok === true ? "ok" : info?.ok === false ? "down" : "ok");
      const lat = info?.latencyMs != null ? `<span class="alt">${Math.round(info.latencyMs)} ms</span>` : "";
      return `<div class="saglik-satir"><span>${esc(p.label)}</span><span class="u-flex u-items-center u-gap-6">${lat}${badge(st)}</span></div>`;
    });

    const gmStatus = gmaps?.available ? "ok" : gmaps?.configured === false ? "unconfigured" : "down";
    rows.push(`<div class="saglik-satir"><span>Google Maps Platform</span><span>${badge(gmStatus)}</span></div>`);
    return rows.join("");
  }

  function renderOpenDataLayerStatusHTML(summary, loading = false) {
    if (loading) {
      return `<div class="katman-durum"><span class="durum-rozet soluk">${esc(t("settings.layerLoading"))}</span></div>`;
    }
    if (!summary || !summary.loaded) {
      return "";
    }
    if (summary.isSourceError) {
      return `<div class="katman-durum" role="status"><span class="durum-rozet hata">${esc(t("settings.layerSourceError"))}</span></div>`;
    }
    if (summary.isMissing) {
      return `<div class="katman-durum" role="status"><span class="durum-rozet hata">${esc(t("settings.layerMissing"))}</span></div>`;
    }
    const parts = [];
    if (summary.isStale) {
      parts.push(`<span class="durum-rozet uyari">${esc(t("settings.layerStaleWarn", { date: summary.updatedDate || "?" }))}</span>`);
      parts.push(`<span>${esc(t("settings.layerCountOnly", { n: summary.count }))}</span>`);
    } else {
      const countLabel = summary.updatedDate
        ? t("settings.layerCountDate", { n: summary.count, date: summary.updatedDate })
        : t("settings.layerCountOnly", { n: summary.count });
      parts.push(`<span class="durum-rozet iyi">${esc(countLabel)}</span>`);
    }
    return `<div class="katman-durum" role="status">${parts.join("")}</div>`;
  }

  function pilotLayersLabel() {
    const trigger = typeof document !== "undefined" ? document.querySelector?.("[data-pilot-open-toggle]") : null;
    return (trigger?.textContent || "").trim() || "Pilot Katmanlar";
  }

  /** Ayar bölümü: h3 başlık + içerik. */
  function group(id, title, body, trailing) {
    return `<section class="ayar-grup" data-ayar-grup="${id}" aria-label="${esc(title)}">${sectionHeader({ title, level: 3, trailing })}${body}</section>`;
  }

  const label = (id, text) => `<p class="ayar-etiket" id="${id}">${esc(text)}</p>`;

  function notificationPermission() {
    return izinDurumu();
  }

  function renderNotificationsHTML() {
    const permission = notificationPermission();
    const pill = {
      granted: statusPill({ kind: "canli", text: t("settings.notifGranted") }),
      denied: statusPill({ kind: "hata", text: t("settings.notifDenied") }),
      default: statusPill({ kind: "uyari", text: t("settings.notifDefault") }),
      unsupported: statusPill({ kind: "bilgi", text: t("settings.notifUnsupported") }),
    }[permission];
    const watches = typeof NotificationEngine?.getWatches === "function" ? NotificationEngine.getWatches().length : 0;
    const hint = permission === "denied" ? "settings.notifDeniedHint" : permission === "unsupported" ? "settings.notifUnsupportedHint" : "settings.notifDesc";
    return `
      <div class="katman-satir">
        <div class="katman-bilgi">
          <div class="katman-baslik">${iconSvg("alert", 16)} <span>${esc(t("settings.notifPermission"))}</span> ${pill}</div>
          <div class="alt">${esc(t(hint))}</div>
        </div>
        ${permission === "default" ? `<button type="button" class="btn kucuk birincil" id="bildirimIzinBtn">${esc(t("settings.notifEnable"))}</button>` : ""}
      </div>
      <div class="katman-satir">
        <div class="katman-bilgi">
          <div class="alt" id="bildirimAlarmOzet">${esc(t("settings.notifWatches", { n: watches }))}</div>
        </div>
        ${watches ? `<button type="button" class="btn kucuk" id="bildirimTemizleBtn">${esc(t("settings.notifClear"))}</button>` : ""}
      </div>${arizaBildirimiVar() ? `
      <div class="katman-satir">
        <div class="katman-bilgi">
          <div class="katman-baslik"><span id="arizaBaslik">${esc(t("settings.lineAlerts"))}</span></div>
          <div class="alt">${esc(t("settings.lineAlertsDesc"))}</div>
        </div>
        <button type="button" class="btn kucuk" id="arizaBtn" aria-pressed="false" aria-labelledby="arizaBaslik" disabled>…</button>
      </div>` : ""}`;
  }

  function bindNotifications({ yenile = false } = {}) {
    const box = document.querySelector("#bildirimKart");
    const redraw = () => {
      const current = document.querySelector("#bildirimKart");
      if (!current) return;
      current.innerHTML = renderNotificationsHTML();
      bindNotifications({ yenile: true });
    };
    // Android'de izin durumu eşzamansız okunur: değiştiyse kart yeniden yazılır.
    if (yenile) {
      const once = notificationPermission();
      void izinYenile().then((d) => {
        if (d !== once) redraw();
      });
    }
    const ariza = box?.querySelector?.("#arizaBtn");
    if (ariza) {
      const goster = (acik) => {
        ariza.disabled = false;
        ariza.classList.toggle("birincil", acik);
        ariza.setAttribute("aria-pressed", String(acik));
        ariza.textContent = t(acik ? "settings.layerOn" : "settings.layerOff");
      };
      void arizaBildirimiAcik().then(goster);
      ariza.addEventListener("click", async () => {
        const acik = ariza.getAttribute("aria-pressed") !== "true";
        if (acik && notificationPermission() !== "granted") await izinIste();
        await arizaBildirimiAyarla(acik, S);
        goster(acik);
      });
    }
    box?.querySelector?.("#bildirimIzinBtn")?.addEventListener("click", async () => {
      await izinIste();
      redraw();
    });
    box?.querySelector?.("#bildirimTemizleBtn")?.addEventListener("click", () => {
      NotificationEngine.clearWatches?.();
      redraw();
      callbacks.ciz?.(false);
    });
  }

  function openSettings(options = {}) {
    const tema = S.theme || "system";
    const havaAcik = Boolean(callbacks.weatherTheme?.isEnabled());
    const stil = S.mapStyle || "standart";
    const proxy = S.proxyUrl || "";
    const lang = getLang();
    const legal = LEGAL_LINKS[lang === "en" ? "en" : "tr"];
    const counts = backupCounts(S);
    const dolumAktif = Boolean(S.dolum);
    const wifiAktif = Boolean(S.wifi);
    const dolumSummary = typeof mc?.getDolumDurum === "function" ? mc.getDolumDurum() : summarizeOpenDataLayer("dolum", null);
    const wifiSummary = typeof mc?.getWifiDurum === "function" ? mc.getWifiDurum() : summarizeOpenDataLayer("wifi", null);

    renderBox(
      `
      <div class="modal-baslik">
        <h2 id="modalBaslik">${iconSvg("settings", 18)} ${esc(t("settings.title"))}</h2>
        <button type="button" class="btn ikon" data-modal-kapat aria-label="${esc(t("common.close"))}">${iconSvg("close", 18)}</button>
      </div>

      ${places ? group("yerler", t("places.title"), `<div class="ayar-kisayol">
        <button type="button" class="btn" id="settingsPlaces">${iconSvg("konum", 16)} ${esc(t("places.title"))}</button>
      </div>`) : ""}

      ${group("gorunum", t("settings.groupAppearance"), `

      ${label("ayarRenkModu", t("appearance.colorMode"))}
      <div class="segment" id="temaSegment" role="group" aria-labelledby="ayarRenkModu">
        <button type="button" data-tema="system" class="${tema === "system" ? "aktif" : ""}" aria-pressed="${tema === "system" ? "true" : "false"}">${esc(t("settings.themeSystem"))}</button>
        <button type="button" data-tema="light" class="${tema === "light" ? "aktif" : ""}" aria-pressed="${tema === "light" ? "true" : "false"}">${iconSvg("sun", 15)} ${esc(t("settings.themeLight"))}</button>
        <button type="button" data-tema="dark" class="${tema === "dark" ? "aktif" : ""}" aria-pressed="${tema === "dark" ? "true" : "false"}">${iconSvg("moon", 15)} ${esc(t("settings.themeDark"))}</button>
      </div>

      ${callbacks.weatherTheme ? `${label("ayarHavaTema", t("settings.weatherTheme"))}
      <div class="segment" id="havaTemaSegment" role="group" aria-labelledby="ayarHavaTema" aria-describedby="ayarHavaTemaAlt">
        <button type="button" data-hava="1" class="${havaAcik ? "aktif" : ""}" aria-pressed="${havaAcik ? "true" : "false"}">${esc(t("settings.layerOn"))}</button>
        <button type="button" data-hava="0" class="${havaAcik ? "" : "aktif"}" aria-pressed="${havaAcik ? "false" : "true"}">${esc(t("settings.layerOff"))}</button>
      </div>
      <p class="alt hava-ayar-not" id="ayarHavaTemaAlt">${esc(t("settings.weatherThemeDesc"))} <a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a></p>` : ""}

      ${label("ayarDil", t("settings.language"))}
      <div class="segment" id="langSegment" role="group" aria-labelledby="ayarDil">
        <button type="button" data-lang="tr" lang="tr" class="${lang === "tr" ? "aktif" : ""}" aria-pressed="${lang === "tr" ? "true" : "false"}">Türkçe</button>
        <button type="button" data-lang="en" lang="en" class="${lang === "en" ? "aktif" : ""}" aria-pressed="${lang === "en" ? "true" : "false"}">English</button>
      </div>`)}

      ${group("harita", t("settings.groupMap"), `
      ${label("ayarHaritaStil", t("settings.mapStyle"))}
      <div class="segment" id="haritaStilSegment" role="group" aria-labelledby="ayarHaritaStil">
        <button type="button" data-stil="standart" class="${stil === "standart" ? "aktif" : ""}" aria-pressed="${stil === "standart" ? "true" : "false"}">${esc(t("settings.styleStandard"))}</button>
        <button type="button" data-stil="sade" class="${stil === "sade" ? "aktif" : ""}" aria-pressed="${stil === "sade" ? "true" : "false"}">${esc(t("settings.styleClean"))}</button>
        <button type="button" data-stil="osm" class="${stil === "osm" ? "aktif" : ""}" aria-pressed="${stil === "osm" ? "true" : "false"}">${esc(t("settings.styleOsm"))}</button>
      </div>

      ${label("ayarKatmanlar", t("settings.mapLayers"))}
      <div class="kart katman-kart" id="acikVeriKatmanKart">
        <div class="katman-satir">
          <div class="katman-bilgi">
            <div class="katman-baslik">${iconSvg("card", 16)} <span>${esc(t("settings.layerDolum"))}</span></div>
            <div class="alt">${esc(t("settings.layerDolumDesc"))}</div>
            <div id="dolumKatmanDurum">${renderOpenDataLayerStatusHTML(dolumSummary)}</div>
          </div>
          <button type="button" class="btn kucuk ${dolumAktif ? "birincil" : ""}" id="katmanDolumBtn" aria-pressed="${dolumAktif ? "true" : "false"}">${esc(dolumAktif ? t("settings.layerOn") : t("settings.layerOff"))}</button>
        </div>
        <div class="katman-satir">
          <div class="katman-bilgi">
            <div class="katman-baslik">${iconSvg("wifi", 16)} <span>${esc(t("settings.layerWifi"))}</span></div>
            <div class="alt">${esc(t("settings.layerWifiDesc"))}</div>
            <div id="wifiKatmanDurum">${renderOpenDataLayerStatusHTML(wifiSummary)}</div>
          </div>
          <button type="button" class="btn kucuk ${wifiAktif ? "birincil" : ""}" id="katmanWifiBtn" aria-pressed="${wifiAktif ? "true" : "false"}">${esc(wifiAktif ? t("settings.layerOn") : t("settings.layerOff"))}</button>
        </div>
        <div class="katman-satir settings-pilot-satir">
          <div class="katman-bilgi">
            <div class="katman-baslik">${iconSvg("katman", 16)} <span>${esc(pilotLayersLabel())}</span></div>
          </div>
          <button type="button" class="btn kucuk" id="katmanPilotBtn" aria-haspopup="dialog">${esc(t("common.open"))}</button>
        </div>
        <div class="katman-atif" id="ibbAcikVeriAtif">${esc(t("settings.layerIbbAttribution"))}</div>
      </div>`)}

      ${group("bildirim", t("settings.groupNotifications"), `
      <div class="kart katman-kart" id="bildirimKart">${renderNotificationsHTML()}</div>`)}

      ${group("yedek", t("settings.backupTitle"), `
      <div class="kart yedek-kart" id="favYedekKart">
        <div class="alt">${esc(t("settings.backupDesc"))}</div>
        <div class="alt" id="yedekOzet"><b class="u-ink">${esc(t("favorites.backupSummary", counts))}</b></div>
        <div class="yedek-aksiyonlar">
          <button type="button" class="btn birincil" id="favYedekIndirBtn">${iconSvg("download", 15)} ${esc(t("settings.backupExport"))}</button>
          <button type="button" class="btn" id="favYedekIceAktarBtn">${iconSvg("upload", 15)} ${esc(t("settings.backupImport"))}</button>
          <input type="file" id="favYedekDosyaInput" class="sr-only" tabindex="-1" accept=".json,application/json" aria-label="${esc(t("settings.backupFileLabel"))}">
        </div>
        <div id="favYedekDurum" class="yedek-durum" role="status" aria-live="polite"></div>
      </div>`, raw(`<button type="button" class="btn kucuk" id="ayarKlasorYonetBtn">${iconSvg("folder", 14)} ${esc(t("favorites.manageFoldersBtn"))}</button>`))}

      ${group("depolama", t("settings.groupStorage"), `
      <button type="button" class="ayar-satir tik" id="cacheTemizleBtn">
        <span class="ayar-bilgi">
          <span class="ayar-baslik">${esc(t("settings.clearCache"))}</span>
          <span class="ayar-alt">${esc(t("settings.clearCacheDesc"))}</span>
        </span>
        <span class="btn kucuk" aria-hidden="true">${iconSvg("refresh", 14)} ${esc(t("common.clear"))}</span>
      </button>`)}

      ${group("gelismis", t("settings.groupAdvanced"), `
      ${label("ayarSaglik", t("settings.providerHealth"))}
      <div class="u-mb-10 kart" id="providerHealthBox" role="group" aria-labelledby="ayarSaglik">
        ${renderHealthRows(null, null)}
      </div>

      ${label("ayarProxy", t("settings.proxy"))}
      <div class="u-mb-10 kart">
        <label class="alt" for="proxyInput">${esc(t("settings.proxyHint"))}</label>
        <div class="u-flex u-gap-8">
          <input class="giris" id="proxyInput" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://ornek.pages.dev" value="${esc(proxy)}">
          <button type="button" class="btn" id="proxyKaydetBtn">${esc(t("common.save"))}</button>
        </div>
      </div>`)}

      <div class="u-mt-12 kart">
        <div class="bas">${esc(t("settings.version", { version: APP_VERSION.replace(/^(\d+\.\d+)\.0$/, "$1") }))}</div>
        <p class="alt u-mt-8" id="ayarBeyan">${esc(OFFICIAL_DISCLAIMER[lang === "en" ? "en" : "tr"])}</p>
        <div class="alt">${esc(t("settings.dataFrom"))}: İETT · Metro İstanbul · TCDD Marmaray · Şehir Hatları · İSPARK · TKM · Transitous</div>
        <div class="alt" id="ayarIbbLisans">${esc(t("settings.ibbOpenData"))} · <a href="${IBB_LICENSE_URL}" target="_blank" rel="noopener">${esc(t("settings.ibbLicense"))}</a></div>
        <div class="alt u-mt-8"><a href="./hakkinda/" target="_blank" rel="noopener">${esc(t("settings.about"))}</a>
          · <a href="${legal.privacy}" target="_blank" rel="noopener">${esc(t("settings.privacy"))}</a>
          · <a href="${legal.terms}" target="_blank" rel="noopener">${esc(t("settings.terms"))}</a>
          · <a href="${legal.sources}" target="_blank" rel="noopener">${esc(t("settings.sources"))}</a>
          · <a href="${legal.licenses}" target="_blank" rel="noopener">${esc(t("settings.licenses"))}</a>
          · <a href="${TRANSITOUS_SOURCES_URL}" target="_blank" rel="noopener">${esc(t("settings.routeSources"))}</a></div>
      </div>
    `,
      { ...options, kind: "settings" }
    );

    document.querySelector("#settingsPlaces")?.addEventListener("click", () => places.list(openSettings));
    // İlk çizim son bilinen durumu gösterir; gerçek izin cihazdan okunur (izin penceresi açılmaz).
    bindNotifications({ yenile: true });

    // Populate live provider health asynchronously without blocking modal open
    Promise.all([
      typeof DataProvider?.getHealth === "function"
        ? Promise.resolve().then(() => DataProvider.getHealth()).catch(() => null)
        : Promise.resolve(null),
      typeof GoogleMapsService?.checkAvailability === "function" ? GoogleMapsService.checkAvailability().catch(() => null) : Promise.resolve(null),
    ]).then(([health, gmaps]) => {
      const box = document.querySelector("#providerHealthBox");
      if (box) box.innerHTML = renderHealthRows(health, gmaps);
    });

    document.querySelectorAll("#langSegment button").forEach((b) => {
      b.addEventListener("click", () => {
        const nextLang = b.dataset.lang;
        setLang(nextLang);
        KV.set("lang", nextLang);
        mc?.trafikBilgiYaz?.();
        mc?.isparkBilgiYaz?.();
        mc?.dolumBilgiYaz?.();
        mc?.wifiBilgiYaz?.();
        openSettings({ focusSelector: `#langSegment button[data-lang="${nextLang}"]` });
        callbacks.ciz?.(false);
      });
    });

    document.querySelectorAll("#havaTemaSegment button").forEach((b) => {
      b.addEventListener("click", () => {
        const on = b.dataset.hava === "1";
        callbacks.weatherTheme?.setEnabled(on);
        document.querySelectorAll("#havaTemaSegment button").forEach((x) => {
          const active = x === b;
          x.classList.toggle("aktif", active);
          x.setAttribute("aria-pressed", active ? "true" : "false");
        });
      });
    });

    document.querySelectorAll("#temaSegment button").forEach((b) => {
      b.addEventListener("click", () => {
        callbacks.applyTheme?.(b.dataset.tema);
        document.querySelectorAll("#temaSegment button").forEach((x) => {
          const active = x === b;
          x.classList.toggle("aktif", active);
          x.setAttribute("aria-pressed", active ? "true" : "false");
        });
      });
    });

    document.querySelectorAll("#haritaStilSegment button").forEach((b) => {
      b.addEventListener("click", () => {
        applyMapStyle(S, mc, b.dataset.stil);
        document.querySelectorAll("#haritaStilSegment button").forEach((x) => {
          const active = x === b;
          x.classList.toggle("aktif", active);
          x.setAttribute("aria-pressed", active ? "true" : "false");
        });
      });
    });

    const syncLayerToggleBtn = (btn, active) => {
      if (!btn) return;
      btn.classList.toggle("birincil", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      btn.textContent = active ? t("settings.layerOn") : t("settings.layerOff");
    };

    document.querySelector("#katmanDolumBtn")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget || document.querySelector("#katmanDolumBtn");
      const next = !S.dolum;
      resolvedStore.set({ dolum: next });
      KV.set("dolum", next);
      syncLayerToggleBtn(btn, next);
      const statusBox = document.querySelector("#dolumKatmanDurum");
      if (next) {
        if (statusBox) statusBox.innerHTML = renderOpenDataLayerStatusHTML(null, true);
        const summary = typeof mc?.dolumYukle === "function" ? await mc.dolumYukle() : summarizeOpenDataLayer("dolum", null);
        const latestBox = document.querySelector("#dolumKatmanDurum");
        if (latestBox) latestBox.innerHTML = renderOpenDataLayerStatusHTML(summary, false);
      } else {
        mc?.dolumKatmani?.clearLayers?.();
        mc?.dolumBilgiYaz?.();
      }
    });

    // Pilot layers live inside the layers menu (Faz 12): open the floating pilot panel.
    document.querySelector("#katmanPilotBtn")?.addEventListener("click", () => {
      close();
      document.querySelector("[data-pilot-open-toggle]")?.click();
    });

    document.querySelector("#katmanWifiBtn")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget || document.querySelector("#katmanWifiBtn");
      const next = !S.wifi;
      resolvedStore.set({ wifi: next });
      KV.set("wifi", next);
      syncLayerToggleBtn(btn, next);
      const statusBox = document.querySelector("#wifiKatmanDurum");
      if (next) {
        if (statusBox) statusBox.innerHTML = renderOpenDataLayerStatusHTML(null, true);
        const summary = typeof mc?.wifiYukle === "function" ? await mc.wifiYukle() : summarizeOpenDataLayer("wifi", null);
        const latestBox = document.querySelector("#wifiKatmanDurum");
        if (latestBox) latestBox.innerHTML = renderOpenDataLayerStatusHTML(summary, false);
      } else {
        mc?.wifiKatmani?.clearLayers?.();
        mc?.wifiBilgiYaz?.();
      }
    });

    document.querySelector("#proxyKaydetBtn")?.addEventListener("click", () => {
      const val = document.querySelector("#proxyInput")?.value.trim() || "";
      saveProxyUrl(S, val);
      const btn = document.querySelector("#proxyKaydetBtn");
      if (btn) btn.textContent = t("common.saved");
    });

    function showBackupStatus(message, tone = "success") {
      const statusEl = document.querySelector("#favYedekDurum");
      if (!statusEl) return;
      const mode = typeof tone === "boolean" ? (tone ? "error" : "success") : tone;
      const isError = mode === "error";
      const cls = isError ? "hata" : mode === "success" ? "bilgi" : "";
      statusEl.className = `duyuru yedek-durum${cls ? ` ${cls}` : ""}`;
      statusEl.setAttribute("role", isError ? "alert" : "status");
      statusEl.setAttribute("aria-live", isError ? "assertive" : "polite");
      statusEl.innerHTML = `<span class="duyuru-ikon">${iconSvg(mode === "success" ? "check" : "alert", 16)}</span><span>${esc(message)}</span>`;
    }

    function updateBackupSummary() {
      const summaryEl = document.querySelector("#yedekOzet");
      if (!summaryEl) return;
      summaryEl.innerHTML = `<b class="u-ink">${esc(t("favorites.backupSummary", backupCounts(S)))}</b>`;
    }

    document.querySelector("#ayarKlasorYonetBtn")?.addEventListener("click", () => {
      openFavoriteFolders({ returnToSettings: true });
    });

    const exportBtn = document.querySelector("#favYedekIndirBtn");
    exportBtn?.addEventListener("click", async () => {
      if (exportBtn.disabled || exportBtn.hasAttribute?.("disabled")) return;
      exportBtn.disabled = true;
      exportBtn.setAttribute?.("disabled", "");
      try {
        const json = exportFavoriteBackup(resolvedStore);
        const result = await saveJsonBackupFile(formatBackupFilename(), json);
        if (result?.cancelled) {
          showBackupStatus(t("settings.backupExportCancelled"), "warning");
        } else if (result?.saved) {
          showBackupStatus(t("settings.backupExportDone", backupCounts(S)), "success");
        } else {
          showBackupStatus(t("settings.backupExportError"), "error");
        }
      } catch (err) {
        const knownImportErr = ["invalid-json", "unsupported-version", "invalid-data", "storage-failed"].includes(err?.code);
        showBackupStatus(knownImportErr ? backupErrorMessage(err) : t("settings.backupExportError"), "error");
      } finally {
        exportBtn.disabled = false;
        exportBtn.removeAttribute?.("disabled");
      }
    });

    const fileInput = document.querySelector("#favYedekDosyaInput");
    document.querySelector("#favYedekIceAktarBtn")?.addEventListener("click", () => {
      fileInput?.click?.();
    });

    fileInput?.addEventListener("change", async (e) => {
      const input = e?.target || fileInput;
      const file = input?.files?.[0];
      if (!file) return;
      try {
        const text = await readFileText(file);
        const merged = await importFavoriteBackup(resolvedStore, text);
        if (S.favKlasor && !merged.favoriteFolders.some((f) => f.id === S.favKlasor)) {
          S.favKlasor = null;
        }
        updateBackupSummary();
        showBackupStatus(t("settings.backupImportDone", backupCounts(S)), false);
        callbacks.ciz?.(callbacks.sayfa?.()?.tur === "yakin");
      } catch (err) {
        showBackupStatus(backupErrorMessage(err), true);
      } finally {
        if (input && "value" in input) input.value = "";
      }
    });

    document.querySelector("#cacheTemizleBtn")?.addEventListener("click", async () => {
      try {
        await KV.clearCache();
        if ("caches" in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        const alt = document.querySelector("#cacheTemizleBtn .ayar-alt");
        if (alt) alt.textContent = t("settings.clearCacheDone");
      } catch {
        // ignore
      }
    });
  }

  return { openSettings };
}
