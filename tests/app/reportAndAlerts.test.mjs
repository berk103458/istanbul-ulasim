import test from "node:test";
import assert from "node:assert/strict";
import { hataBildirUrl, hataBildirHTML, HATA_BILDIR_ADRES } from "../../src/ui/reportLink.js";
import { renderStopAlertsHTML } from "../../src/views/stopDetail/bus.js";
import { setLang } from "../../src/i18n/index.js";

test("hata bildir yalnız mailto: konu ve gövdede konu + sürüm, başka uç nokta yok", () => {
  setLang("tr");
  const url = hataBildirUrl("34G hattı", "2.0.0");
  assert.ok(url.startsWith(`mailto:${HATA_BILDIR_ADRES}?subject=`));
  const q = new URLSearchParams(url.split("?")[1]);
  assert.match(q.get("subject"), /34G hattı/);
  assert.match(q.get("body"), /Sürüm: 2\.0\.0/);
  assert.doesNotMatch(hataBildirHTML("x"), /href="https?:|<form|fetch\(/);
});

test("durak panosu varış uyarısı: kodsuz durakta yok, hat başına bir düğme", () => {
  assert.equal(renderStopAlertsHTML({ ad: "X" }, [{ hat: "34G", yon: "G" }]), "");
  const html = renderStopAlertsHTML({ ad: "Köyiçi", kod: "214432" }, [{ hat: "131Y", yon: "G", hedef: "Kartal" }, { hat: "11ÇB", yon: "D", hedef: "" }]);
  assert.equal((html.match(/data-bildir-hat=/g) || []).length, 2);
  assert.match(html, /data-bildir-durak="214432"/);
  assert.match(html, /aria-pressed="false"/);
});
