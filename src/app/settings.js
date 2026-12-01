import { Bridge } from "../core/bridge.js";
import { KV } from "../core/storage.js";
import { restorePreferences } from "../state/store.js";

export function applyMapStyle(S, mc, mapStyle) {
  S.mapStyle = mapStyle;
  KV.set("mapStyle", mapStyle);
  mc.updateBaseLayer();
}

function configureProxy(proxyUrl) {
  if (typeof Bridge.setProxyUrl === "function") Bridge.setProxyUrl(proxyUrl);
}

export function saveProxyUrl(S, proxyUrl) {
  S.proxyUrl = proxyUrl;
  KV.set("proxyUrl", proxyUrl);
  configureProxy(proxyUrl);
}

/** Map toggle button state: the `aktif` class for styling and `aria-pressed` for assistive tech. */
export function setTogglePressed(button, pressed) {
  if (!button) return;
  const on = Boolean(pressed);
  button.classList?.toggle("aktif", on);
  button.setAttribute?.("aria-pressed", on ? "true" : "false");
}

export function createSettings(store, mc) {
  const S = store.get();

  function bind() {
    // Announce the toggles as "not pressed" before the saved state is restored.
    setTogglePressed(document.querySelector("#trafikBtn"), S.trafik);
    setTogglePressed(document.querySelector("#isparkBtn"), S.ispark);

    document.querySelector("#trafikBtn")?.addEventListener("click", () => {
      store.set({ trafik: !S.trafik });
      setTogglePressed(document.querySelector("#trafikBtn"), S.trafik);
      KV.set("trafik", S.trafik);
      if (S.trafik) mc.trafikYukle();
      else {
        mc.trafikKatmani.clearLayers();
        mc.trafikBilgiYaz();
      }
    });

    document.querySelector("#isparkBtn")?.addEventListener("click", () => {
      store.set({ ispark: !S.ispark });
      setTogglePressed(document.querySelector("#isparkBtn"), S.ispark);
      KV.set("ispark", S.ispark);
      if (S.ispark) mc.isparkYukle();
      else {
        mc.isparkKatmani.clearLayers();
        mc.isparkBilgiYaz();
      }
    });
  }

  async function restore() {
    const { trafik, ispark } = await restorePreferences(store);
    if (S.proxyUrl) configureProxy(S.proxyUrl);

    store.set({ trafik });
    setTogglePressed(document.querySelector("#trafikBtn"), S.trafik);
    if (S.trafik) mc.trafikYukle();

    store.set({ ispark });
    setTogglePressed(document.querySelector("#isparkBtn"), S.ispark);
    if (S.ispark) mc.isparkYukle();

    if (S.dolum && typeof mc.dolumYukle === "function") mc.dolumYukle();
    if (S.wifi && typeof mc.wifiYukle === "function") mc.wifiYukle();
  }

  return { bind, restore };
}
