/**
 * Hat odağı arayüzü: harita üstündeki "34B · Gidiş → … — Kapat" şeridi ve Escape ile çıkış.
 * Odak durumu mapController'dadır (enterLineFocus / exitLineFocus); bu modül yalnız
 * "linefocuschange" olayını dinler ve çıkışı navigation.odakKapat üzerinden ister.
 * Şeridin kapat düğmesi, kamera takibi düğmesinden (data-ak="takip") ayrıdır.
 */
import { t } from "../i18n/index.js";
import { button } from "../ui/components/index.js";
import { bas } from "../ui/format.js";
import { html, raw } from "../ui/html.js";
import { iconSvg } from "../ui/icons.js";

const DIRECTION_KEYS = { G: "bus.focusOutbound", D: "bus.focusReturn" };

/** Odak için görünen metin: "34B · Gidiş → SON DURAK" (yön bilinmiyorsa yalnız hat). */
export function lineFocusLabel(S, focus) {
  if (!focus?.hat) return "";
  const parts = [focus.hat];
  const stops = S.hatVeri?.[focus.hat]?.duraklar?.[focus.yon];
  const last = stops?.length ? bas(stops[stops.length - 1].ad || "") : "";
  const dir = DIRECTION_KEYS[focus.yon] ? t(DIRECTION_KEYS[focus.yon]) : "";
  const detail = [dir, last ? `→ ${last}` : ""].filter(Boolean).join(" ");
  if (detail) parts.push(detail);
  return parts.join(" · ");
}

export function renderLineFocusStrip(S, focus) {
  const label = lineFocusLabel(S, focus);
  return html`<span class="hat-odak-yazi">${label}</span>${button({
    label: html`${raw(iconSvg("close", 16))}<span>${t("common.close")}</span>`,
    size: "kucuk",
    className: "hat-odak-kapat",
    attrs: { "data-odak-kapat": true, "aria-label": t("bus.focusClose", { hat: focus.hat }), title: t("bus.focusClose", { hat: focus.hat }) },
  })}`;
}

/** Escape'i başka bir katman (diyalog, alt sayfa, seçim bandı, metin alanı) sahipleniyor mu? */
export function escapeOwnedElsewhere(event, doc = document) {
  if (event.defaultPrevented) return true;
  if (doc.querySelector?.("#altModal:not([hidden]), dialog[open], #secimBandi.acik")) return true;
  const target = event.target;
  if (target && typeof target.closest === "function") {
    if (target.closest('input, textarea, select, [contenteditable="true"], [aria-expanded="true"], [data-pr-details]')) return true;
  }
  return false;
}

export function createLineFocusUi(S, mc, { odakKapat }) {
  const el = () => document.querySelector("#hatOdakSerit");

  function render() {
    const strip = el();
    if (!strip) return;
    const focus = mc.getLineFocus();
    strip.classList.toggle("acik", Boolean(focus));
    if (!focus) {
      strip.replaceChildren();
      return;
    }
    strip.setAttribute("aria-label", t("bus.focusRegion"));
    const hadFocus = strip.contains(document.activeElement);
    strip.innerHTML = String(renderLineFocusStrip(S, focus));
    // Yeniden çizimde (yön geldi, dil değişti) klavye odağı düğmede kalsın.
    if (hadFocus) strip.querySelector("[data-odak-kapat]")?.focus({ preventScroll: true });
  }

  function bind() {
    mc.map.on("linefocuschange", render);
    el()?.addEventListener("click", (e) => {
      if (!e.target.closest?.("[data-odak-kapat]")) return;
      odakKapat();
      // Düğme DOM'dan kalkar: klavye odağı gövdeye düşmesin, sayfa başlığına (h1) geçsin.
      const heading = document.querySelector("#sayfaBaslik");
      if (heading && typeof heading.focus === "function") {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !mc.getLineFocus() || escapeOwnedElsewhere(e)) return;
      e.preventDefault();
      odakKapat();
    });
    if (typeof MutationObserver === "function") {
      new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    }
    render();
  }

  return { bind, render };
}
