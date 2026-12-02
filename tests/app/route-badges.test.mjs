// Ekran geri bildirimi Madde 1: rota adımlarında hat rozeti hat sayfasını açar.
import test from "node:test";
import assert from "node:assert/strict";
import { bacakRozet, hatSayfasiVar, zincirHTML } from "../../src/views/route/shared.js";

test("birleşik otobüs rozetinde her hat ayrı data-hat düğmesidir", () => {
  const html = bacakRozet({ tur: "otobus", hat: "18D", ekHat: ["18K"], renk: "#0a56e0" });
  const hatlar = [...html.matchAll(/<button type="button" class="rozet-tikla" data-hat="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(hatlar, ["18D", "18K"]);
  assert.match(html, /aria-label="18K hat bilgisi"/);
  assert.match(html, /<span aria-hidden="true">\/<\/span>/);
});

test("yürüme, vapur, raylı ve Metrobüs rozetleri tıklanamaz kalır", () => {
  for (const b of [
    { tur: "vapur", hat: "Kadıköy-Eminönü" },
    { tur: "metro", hat: "M2" },
    { tur: "marmaray", hat: "Marmaray" },
    { tur: "otobus", hat: "Metrobüs" },
  ]) {
    assert.equal(hatSayfasiVar(b), false, b.hat);
    assert.doesNotMatch(bacakRozet(b), /<button|data-hat/, b.hat);
  }
  const chain = zincirHTML({ bacaklar: [{ tur: "yuru", kalkis: 0, varis: 5 }, { tur: "otobus", hat: "13Y", kalkis: 5, varis: 30 }] });
  assert.equal((chain.match(/data-hat=/g) || []).length, 1);
  assert.match(chain, /data-hat="13Y"/);
});

test("hat kodu kaçışlanır", () => {
  assert.doesNotMatch(bacakRozet({ tur: "otobus", hat: '"><img src=x>' }), /<img/);
});
