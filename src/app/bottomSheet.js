/*
 * Three-detent bottom sheet (Faz 12).
 *
 * Detents: "kapali" (~22% — handle + current stop row), "yarim" (~50%), "tam" (~90%).
 * Legacy body classes are kept so older callers keep working:
 *   kapali -> body.tam   (map fills the screen)
 *   yarim  -> no class   ("normal")
 *   tam    -> body.genis (sheet fills the screen)
 * The sheet moves only with `transform`; the map is full-bleed underneath and is
 * never resized or touched during a drag. After settling on "kapali"/"tam" the
 * map pans briefly only if the focus point is hidden (see scheduleReveal).
 * On >= 900px the sheet becomes a fixed side panel and detents are ignored.
 */

import { t as translate } from "../i18n/index.js";

export const SHEET_DETENTS = Object.freeze({ kapali: 0.22, yarim: 0.5, tam: 0.9 });
export const SIDE_PANEL_MIN_WIDTH = 900;
const STORAGE_KEY = "iu.sheetDetent";
const LEGACY = { normal: "yarim", genis: "tam", tam: "kapali" };
const ORDER = ["kapali", "yarim", "tam"];
/** Accessible name of the handle per detent: current state + what activating it does. */
export const SHEET_LABEL_KEYS = Object.freeze({
  kapali: "panel.sheetState.kapali",
  yarim: "panel.sheetState.yarim",
  tam: "panel.sheetState.tam",
});

/** Detent a click / Enter / Space on the handle moves to. */
export function nextDetent(detent) {
  return detent === "yarim" ? "tam" : "yarim";
}

/** Normalises legacy ("normal" | "genis" | "tam") and new detent names. */
export function normalizeDetent(name, legacy = true) {
  if (ORDER.includes(name) && !legacy) return name;
  if (legacy && name in LEGACY) return LEGACY[name];
  return ORDER.includes(name) ? name : "yarim";
}

/** Legacy name the rest of the app understands for a detent. */
export function legacyName(detent) {
  return detent === "tam" ? "genis" : detent === "kapali" ? "tam" : "normal";
}

/** Sheet offset (px from its fully open position) for a detent in a viewport of height H. */
export function detentOffset(detent, H) {
  return Math.round(H * (SHEET_DETENTS.tam - (SHEET_DETENTS[detent] ?? SHEET_DETENTS.yarim)));
}

/**
 * Chooses the detent a drag settles on: a fast flick moves one step in its
 * direction, otherwise the nearest detent to the released position wins.
 */
export function settleDetent(startDetent, dy, H, velocity = 0) {
  const start = ORDER.indexOf(startDetent) < 0 ? 1 : ORDER.indexOf(startDetent);
  if (Math.abs(velocity) > 0.55 && Math.abs(dy) > 12) {
    const step = velocity < 0 ? 1 : -1; // upward (negative) opens
    return ORDER[Math.max(0, Math.min(ORDER.length - 1, start + step))];
  }
  const pos = detentOffset(ORDER[start], H) + dy;
  let best = ORDER[start];
  let bestDist = Infinity;
  for (const d of ORDER) {
    const dist = Math.abs(detentOffset(d, H) - pos);
    if (dist < bestDist) {
      best = d;
      bestDist = dist;
    }
  }
  return best;
}

export function isSidePanel(width = typeof window !== "undefined" ? window.innerWidth : 0) {
  return width >= SIDE_PANEL_MIN_WIDTH;
}

export const SETTLE_MS = 340;
export const REVEAL_MS = 180;

/** Map recentring is only considered when settling on the closed or full detent (phones only). */
export function shouldReveal(detent, sidePanel = false) {
  return !sidePanel && (detent === "kapali" || detent === "tam");
}

export function createBottomSheet(mc, { storage = safeStorage(), win = typeof window !== "undefined" ? window : null, getFocus = null, t = translate } = {}) {
  const panelEl = () => document.querySelector("#panel");
  const handleEl = () => document.querySelector("#tutamak");
  let detent = normalizeDetent(storage?.getItem?.(STORAGE_KEY) || "yarim", false);
  let revealTimer = null;

  function apply(prev = null) {
    const b = document.body;
    b.classList.toggle("tam", detent === "kapali");
    b.classList.toggle("genis", detent === "tam");
    b.dataset.sheet = detent;
    syncHandle();
    if (prev && prev !== detent) scheduleReveal();
  }

  /**
   * The handle stays a <button>: aria-expanded says whether the sheet is open
   * at all, the label names the detent and the result of activating it.
   * A missing translation leaves the static label from the markup untouched.
   */
  function syncHandle() {
    const handle = handleEl();
    if (!handle?.setAttribute) return;
    handle.setAttribute("aria-expanded", detent === "kapali" ? "false" : "true");
    const key = SHEET_LABEL_KEYS[detent];
    const label = t(key);
    if (label && label !== key && handle.getAttribute?.("aria-label") !== label) handle.setAttribute("aria-label", label);
  }

  /**
   * After the sheet settles on "kapali" or "tam" (never "yarim", never while
   * dragging), pan briefly only if the focus point (selected stop or the user)
   * is hidden under the sheet or the floating bar. No padding, no resize.
   */
  function scheduleReveal() {
    clearTimeout(revealTimer);
    if (!shouldReveal(detent, isSidePanel(win?.innerWidth))) return;
    revealTimer = setTimeout(() => {
      const point = getFocus?.();
      const p = panelEl();
      if (!point || !p || p.classList.contains("suruk")) return;
      const H = win?.innerHeight || 0;
      const bar = document.querySelector(".home-header")?.getBoundingClientRect?.();
      mc?.map?.revealPoint?.(point, {
        top: bar ? Math.max(0, bar.bottom) : 0,
        bottom: Math.max(0, H - p.getBoundingClientRect().top),
        duration: REVEAL_MS,
      });
    }, SETTLE_MS);
  }

  function panelKonum() {
    return legacyName(detent);
  }

  function sheetDetent() {
    return detent;
  }

  function panelAyarla(k) {
    const prev = detent;
    detent = normalizeDetent(k, true); // legacy API: "normal" | "genis" | "tam"
    try { storage?.setItem?.(STORAGE_KEY, detent); } catch { /* private mode */ }
    if (detent === "kapali") document.querySelector("#icerik")?.scrollTo?.(0, 0);
    apply(prev);
  }

  /** New-API setter that never interprets "tam" as the legacy collapsed state. */
  function setDetent(d) {
    const prev = detent;
    detent = normalizeDetent(d, false);
    try { storage?.setItem?.(STORAGE_KEY, detent); } catch { /* private mode */ }
    apply(prev);
  }

  function bind() {
    const panel = panelEl();
    if (!panel) return;
    apply();
    // The i18n layer rewrites the handle's static label on startup and on a
    // language switch; put the detent label back (in the new language).
    const handle = handleEl();
    if (handle && typeof MutationObserver === "function") {
      new MutationObserver(syncHandle).observe(handle, { attributes: true, attributeFilter: ["aria-label"] });
    }
    let y0 = null, x0 = 0, dy = 0, lastY = 0, lastT = 0, vel = 0;
    let bastan = false, surukle = false, iptal = false, k0 = "yarim", ust0 = true, base = 0, H = 0;
    let frame = 0;

    const draw = () => {
      frame = 0;
      const max = detentOffset("kapali", H);
      const y = Math.max(-12, Math.min(max + 24, base + dy));
      panel.style.transform = `translate3d(0, ${y}px, 0)`;
    };

    panel.addEventListener(
      "touchstart",
      (e) => {
        if (isSidePanel(win?.innerWidth)) return;
        const touch = e.touches[0];
        y0 = lastY = touch.clientY;
        x0 = touch.clientX;
        lastT = e.timeStamp || Date.now();
        dy = 0;
        vel = 0;
        surukle = false;
        iptal = false;
        k0 = detent;
        H = win?.innerHeight || 800;
        base = detentOffset(k0, H);
        const ic = document.querySelector("#icerik");
        ust0 = !ic || ic.scrollTop <= 0;
        const ust = touch.clientY - panel.getBoundingClientRect().top < 64;
        bastan = Boolean(e.target.closest("#tutamak")) || k0 === "kapali" || (ust && !e.target.closest("input,select,textarea"));
      },
      { passive: true }
    );

    panel.addEventListener(
      "touchmove",
      (e) => {
        if (y0 == null || iptal) return;
        const touch = e.touches[0];
        dy = touch.clientY - y0;
        const now = e.timeStamp || Date.now();
        if (now > lastT) vel = (touch.clientY - lastY) / (now - lastT);
        lastY = touch.clientY;
        lastT = now;
        if (!surukle && Math.abs(touch.clientX - x0) > Math.abs(dy) + 6) {
          iptal = true;
          return;
        }
        // Content scrolls normally when the sheet is fully open, except for a downward pull at the top.
        const izin = surukle || bastan || (k0 !== "tam" && dy < 0) || (dy > 0 && ust0);
        if (!izin || Math.abs(dy) < 6) return;
        surukle = true;
        e.preventDefault();
        panel.classList.add("suruk");
        if (!frame) frame = requestAnimationFrame(draw);
      },
      { passive: false }
    );

    const bitir = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      panel.classList.remove("suruk");
      panel.style.transform = "";
      if (surukle) setDetent(settleDetent(k0, dy, H, vel));
      y0 = null;
      surukle = false;
    };

    panel.addEventListener("touchend", bitir);
    panel.addEventListener("touchcancel", bitir);
    panel.addEventListener("click", (e) => {
      if (!e.target.closest("#tutamak")) return;
      setDetent(nextDetent(detent));
    });
    panel.addEventListener("keydown", (e) => {
      if (!e.target.closest("#tutamak")) return;
      const i = ORDER.indexOf(detent);
      if (e.key === "ArrowUp") setDetent(ORDER[Math.min(2, i + 1)]);
      else if (e.key === "ArrowDown") setDetent(ORDER[Math.max(0, i - 1)]);
      else if (e.key === "Home") setDetent("tam");
      else if (e.key === "End") setDetent("kapali");
      else return;
      e.preventDefault();
    });
  }

  return { panelKonum, panelAyarla, setDetent, sheetDetent, bind };
}

function safeStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}
