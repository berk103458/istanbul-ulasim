import { Plan } from "../core/router.js";

let workerAg = null;

self.onmessage = (event) => {
  const { id, type, payload = {} } = event.data || {};
  try {
    if (type === "INIT_GRAPH") {
      const t0 = performance.now();
      workerAg = Plan.kur(payload);
      const stopLinesIndex = Plan.buildStopLinesIndex(workerAg);
      const buildMs = Math.round(performance.now() - t0);
      self.postMessage({
        id,
        type,
        ok: true,
        durakCount: workerAg.duraklar.length,
        desenCount: workerAg.desenler.length,
        stopLinesIndex,
        buildMs,
      });
      return;
    }

    if (type === "COMPUTE") {
      if (!workerAg) {
        self.postMessage({ id, type, ok: false, error: "Transit graph not initialized" });
        return;
      }
      const t0 = performance.now();
      const opt = payload.opt || {};
      const adet = payload.adet ?? 4;
      const sonuc = Plan.hesapla(workerAg, payload.a, payload.b, payload.t0, opt, adet);
      const computeMs = Math.round(performance.now() - t0);
      self.postMessage({
        id,
        type,
        ok: true,
        sonuc,
        computeMs,
      });
      return;
    }

    if (type === "SEARCH_PLACES") {
      if (!workerAg) {
        self.postMessage({ id, type, ok: true, places: [] });
        return;
      }
      const places = Plan.yerAra(workerAg, payload.q || "", payload.adet ?? 8);
      self.postMessage({ id, type, ok: true, places });
      return;
    }

    self.postMessage({ id, type, ok: false, error: `Unknown message type: ${type}` });
  } catch (err) {
    self.postMessage({
      id,
      type,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
};
