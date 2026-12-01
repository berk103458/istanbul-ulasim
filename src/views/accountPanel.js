/**
 * Hesap ve kayıtlı yerler: placesPanel'i modal kabuğuna bağlar.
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

  async function openAccount(back) {
    await callbacks.accountReady?.();
    places?.account(back);
  }

  return { places, openAccount };
}
