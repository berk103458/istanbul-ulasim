/**
 * Kayıtlı yerler: placesPanel'i modal kabuğuna bağlar. (Hesap/kayıt özelliği kaldırıldı.)
 */
import { createPlacesPanel } from "./placesPanel.js";

export function createAccountPanel({ S, callbacks, renderBox, modalEl, setDisposer }) {
  const places = callbacks.savedPlaces && createPlacesPanel({
    saved: callbacks.savedPlaces, state: S,
    show(html) {
      renderBox(html, { kind: "places", focusSelector: "#modalBaslik" });
      return modalEl().querySelector(".modal-places");
    },
    setDisposer,
  });

  async function openPlaces(back) {
    await callbacks.accountReady?.();
    places?.list(back);
  }

  return { places, openPlaces };
}
