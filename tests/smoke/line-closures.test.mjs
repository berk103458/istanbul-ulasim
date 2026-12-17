// Kapalı hat kaydının (shared/lineClosures.js) bakım uyarıları. Test kırılmaz, yalnız uyarır:
// kayıt elle tutulur ve unutulursa açılmış hat uygulamada kapalı görünmeye devam eder.
// Canlı denetim Metro İstanbul GetServiceStatuses'a gider; ağ yoksa ya da CLOSURE_LIVE_CHECK=0 ise atlanır.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { LINE_CLOSURES, closureWarnings } from "../../shared/lineClosures.js";

const STATUS_URL = "https://api.ibb.gov.tr/MetroIstanbul/api/MetroMobile/V2/GetServiceStatuses";
const metroLines = JSON.parse(readFileSync(new URL("../../public/data/metro-ag.json", import.meta.url), "utf8"))
  .hatlar.map((h) => h.ad);

function report(t, warnings) {
  for (const w of warnings) {
    const line = `UYARI kapalı hat kaydı · ${w.message}`;
    console.warn(line);
    t.diagnostic(line);
  }
}

test("kapalı hat kaydı geçerli biçimde", () => {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  for (const c of LINE_CLOSURES) {
    assert.ok(c.hat && iso.test(c.baslangic), `${c.hat}: hat ve baslangic (YYYY-AA-GG) zorunlu`);
    assert.ok(c.bitis === null || (iso.test(c.bitis) && c.bitis >= c.baslangic), `${c.hat}: bitis null ya da baslangic'tan sonra olmalı`);
    assert.ok(c.metin?.tr && c.metin?.en && c.kaynak, `${c.hat}: TR/EN metin ve kaynak zorunlu`);
  }
});

test("süresi geçen ya da 90 günü aşan kayıtlar uyarılır", (t) => {
  report(t, closureWarnings({ now: new Date() }));
});

test("Metro İstanbul'un artık bildirmediği kapanışlar uyarılır", async (t) => {
  if (process.env.CLOSURE_LIVE_CHECK === "0") return t.skip("CLOSURE_LIVE_CHECK=0");
  let data;
  try {
    const res = await fetch(STATUS_URL, { signal: AbortSignal.timeout(10000) });
    const body = await res.json();
    if (!res.ok || !body?.Success || !Array.isArray(body.Data)) throw new Error(`HTTP ${res.status}`);
    data = body.Data;
  } catch (error) {
    return t.skip(`Metro hizmet durumu alınamadı (${error.message}); canlı denetim atlandı`);
  }
  const liveLines = data.filter((s) => s?.IsActive && s.LineName).map((s) => s.LineName);
  report(t, closureWarnings({ now: new Date(), liveLines, metroLines }).filter((w) => w.kind === "notLive"));
});
