/**
 * Shared Accessibility Helpers for Views
 * - WCAG AA badge contrast calculation & automatic darkening
 * - Keyboard activation (Enter/Space) for interactive role="button" elements & Esc for map picker
 */

function parseColor(color) {
  const s = String(color || "").trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hex) {
    const raw = hex[1];
    const full = raw.length === 3 ? raw.split("").map((c) => c + c).join("") : raw;
    return [
      parseInt(full.slice(0, 2), 16),
      parseInt(full.slice(2, 4), 16),
      parseInt(full.slice(4, 6), 16),
    ];
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(s);
  if (rgb) {
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  }
  return null;
}

function relativeLuminance(r, g, b) {
  const [rl, gl, bl] = [r, g, b].map((c) => {
    const v = Math.max(0, Math.min(255, c)) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
}

function contrastRatio(lumA, lumB) {
  return (Math.max(lumA, lumB) + 0.05) / (Math.min(lumA, lumB) + 0.05);
}

const WHITE_LUM = 1;
const DARK_LUM = relativeLuminance(17, 24, 39); // #111827

/**
 * Rozet zemin ve yazı rengini WCAG AA (>= 4.5:1) kontrastla hesaplar: { bg, ink }.
 * Geçersiz ya da güvensiz renk değerleri (API'den gelebilir) vurgu rengine düşer.
 */
export function badgeColors(bgColor) {
  const raw = String(bgColor || "").trim();
  if (!raw || !isSafeCssColor(raw)) return { bg: "var(--vurgu)", ink: "var(--vurgu-yazi)" };
  if (raw.startsWith("var(")) {
    if (raw.includes("--uyari") || raw.includes("--iyi") || raw.includes("--hata")) return { bg: raw, ink: "var(--pin-yazi)" };
    if (raw.includes("--vurgu")) return { bg: raw, ink: "var(--vurgu-yazi)" };
    return { bg: raw, ink: "#ffffff" };
  }

  const parsed = parseColor(raw);
  if (!parsed) return { bg: raw, ink: "#ffffff" };

  let [r, g, b] = parsed;
  const lum = relativeLuminance(r, g, b);
  if (contrastRatio(lum, WHITE_LUM) >= 4.6) return { bg: raw, ink: "#ffffff" };
  if (contrastRatio(lum, DARK_LUM) >= 4.6 && lum >= 0.35) return { bg: raw, ink: "#111827" };

  // Darken medium-brightness colors (e.g., M4 magenta #e91e76) slightly so #ffffff text >= 4.7:1
  for (let i = 0; i < 20; i++) {
    r = Math.max(0, Math.floor(r * 0.92));
    g = Math.max(0, Math.floor(g * 0.92));
    b = Math.max(0, Math.floor(b * 0.92));
    if (contrastRatio(relativeLuminance(r, g, b), WHITE_LUM) >= 4.7) break;
  }
  return { bg: `rgb(${r},${g},${b})`, ink: "#ffffff" };
}

/** style="" içine konabilecek güvenli renk mi: #hex, rgb()/rgba(), hsl()/hsla(), var(--ad) ya da renk adı. */
export function isSafeCssColor(value) {
  return /^(#[0-9a-f]{3,8}|rgba?\([\d.,\s%]+\)|hsla?\([\d.,\s%deg]+\)|var\(--[\w-]+\)|[a-z]{3,20})$/i.test(String(value || "").trim());
}

/** Güvenli renk ya da yedek değer (style="--x:…" atamaları için). */
export function safeColor(value, fallback = "var(--vurgu)") {
  return isSafeCssColor(value) ? String(value).trim() : fallback;
}

/**
 * Hat rozeti için style="" değeri: CSS değişkenleri --line-color ve --line-ink.
 * utilities.css'teki [style*="--line-color"] kuralı bunları zemin ve yazı rengi yapar.
 */
export function accessibleBadgeStyle(bgColor) {
  const { bg, ink } = badgeColors(bgColor);
  return `--line-color:${bg};--line-ink:${ink}`;
}

let keyboardBound = false;

export function bindKeyboardActivators() {
  if (keyboardBound || typeof document === "undefined") return;
  keyboardBound = true;

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      const band = document.querySelector("#secimBandi.acik");
      if (band) {
        e.preventDefault();
        document.querySelector("#secimIptal")?.click();
      }
      return;
    }

    if (e.key !== "Enter" && e.key !== " ") return;
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (target.closest("input, textarea, select, button, a")) return;

    const btn = target.closest('[role="button"][tabindex="0"]');
    if (!btn) return;
    // SVG düğümlerinde (raylı şema) .click() yoktur; onları kendi keydown dinleyicisi etkinleştirir.
    if (typeof btn.click !== "function") return;
    e.preventDefault();
    btn.click();
  });

  document.addEventListener("focusin", (e) => {
    const target = e.target;
    if (typeof Element === "undefined" || !(target instanceof Element)) return;
    const panel = document.getElementById("icerik");
    if (!panel || !panel.contains(target)) return;
    // Yalnız klavye odağında kaydır: fare/dokunma basışında kaydırmak, parmak
    // kalktığında tıklamanın satırın dışına düşmesine yol açıyordu.
    if (typeof target.matches === "function") {
      try {
        if (!target.matches(":focus-visible")) return;
      } catch {
        // :focus-visible desteklenmiyorsa eski davranış
      }
    }
    if (typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    if (typeof target.getBoundingClientRect !== "function" || typeof panel.getBoundingClientRect !== "function") return;
    const panelRect = panel.getBoundingClientRect();
    const nav = document.getElementById("sekmeler");
    // Alt menü yalnız panelin altında yatay bir çubukken görünür alanı kısaltır;
    // masaüstünde sol dikey menü (rail) panelle çakışmaz, hesaba katılmaz.
    const navRect = nav && typeof nav.getBoundingClientRect === "function" ? nav.getBoundingClientRect() : null;
    const navTop = navRect && navRect.top > panelRect.top && navRect.left < panelRect.right && navRect.right > panelRect.left
      ? navRect.top
      : window.innerHeight;
    const visibleTop = Math.max(0, panelRect.top);
    const visibleBottom = Math.min(window.innerHeight || navTop, navTop) - 8;
    const rect = target.getBoundingClientRect();
    if (rect.bottom > visibleBottom) {
      panel.scrollTop += rect.bottom - visibleBottom + 12;
    } else if (rect.top < visibleTop) {
      panel.scrollTop -= visibleTop - rect.top + 12;
    }
  });
}
