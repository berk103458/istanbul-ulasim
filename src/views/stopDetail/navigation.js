/**
 * Durak panosu içindeki satır/çip tıklamalarını ilgili görünüme yönlendirir.
 */
export function bindModalNavigation(rootEl, { close, mc, callbacks }) {
  rootEl.querySelectorAll("[data-modal-hat]").forEach((row) => {
    row.addEventListener("click", () => {
      const hat = row.dataset.modalHat;
      const kapino = row.dataset.modalArac;
      close();
      if (kapino) mc.aracOdakla(hat, kapino);
      else if (row.dataset.modalVhatUrl) callbacks.git?.({ tur: "vhat", url: row.dataset.modalVhatUrl });
      else if (row.hasAttribute("data-modal-ferry")) callbacks.git?.({ tur: "vapur" });
      else callbacks.git?.({ tur: "hat", hat });
    });
  });
  rootEl.querySelectorAll("[data-modal-hat-chip]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const hat = chip.dataset.modalHatChip;
      if (!hat) return;
      close();
      callbacks.git?.({ tur: "hat", hat });
    });
  });
  rootEl.querySelectorAll("[data-modal-ist]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const rawId = btn.dataset.modalIst;
      if (!rawId) return;
      close();
      callbacks.git?.({ tur: "ist", id: rawId.startsWith("mr:") ? rawId : Number(rawId) });
    });
  });
  rootEl.querySelectorAll("[data-modal-vhat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const url = btn.dataset.modalVhat;
      if (!url) return;
      close();
      callbacks.git?.({ tur: "vhat", url });
    });
  });
}
