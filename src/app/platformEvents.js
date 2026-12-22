import { App } from "@capacitor/app";

export function bindPlatformEvents({ getModalInstance, hasHistory, geri, panelKonum, panelAyarla, aramaKapat, anayaDon }) {
  window.addEventListener("popstate", () => {
    const modal = getModalInstance();
    if (modal?.isOpen()) {
      modal.close();
      return;
    }
    if (hasHistory()) {
      geri(true);
    }
  });

  // iOS'ta donanımsal geri düğmesi yoktur; App.backButton dinleyicisi kaydedilmez
  // ve programatik kapatma (App.exitApp) çağrılmaz (Apple HIG). Android davranışı korunur.
  const isIosNative = typeof window !== "undefined" && window.Capacitor?.getPlatform?.() === "ios";
  if (isIosNative) return;

  App.addListener("backButton", () => {
    const modal = getModalInstance();
    if (modal?.isOpen()) {
      modal.close();
      return;
    }
    if (aramaKapat?.()) return;
    if (panelKonum() === "genis") {
      panelAyarla("normal");
      return;
    }
    if (hasHistory()) {
      geri(true);
      return;
    }
    if (anayaDon?.()) return;
    App.exitApp();
  }).catch(() => {});
}
