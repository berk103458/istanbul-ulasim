import assert from "node:assert/strict";
import test from "node:test";
import { API } from "../../src/core/api.js";
import { MARMARAY_STATIONS } from "../../src/core/marmaray.js";
import { getLang, setLang } from "../../src/i18n/index.js";
import { createFerryView } from "../../src/views/ferryView.js";
import { createRailView } from "../../src/views/railView.js";
import { freezeTime } from "../fixtures/helpers.mjs";

const callbacks = {
  onYukle() {},
  baslikHTML: (title, _back, action = "") => `<header><h2>${title}</h2>${action}</header>`,
  getCizimNo: () => 1,
  sayfa: () => ({}),
  panelYenile() {},
  git() {},
};
const mc = { aktifHatlarAyarla() {} };

function stub(t, target, values) {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, target[key]]));
  Object.assign(target, values);
  t.after(() => Object.assign(target, previous));
}

const LINES = [
  { id: 1, ad: "M2", uzun: "Yenikapı - Hacıosman Metro Hattı", renk: "#00a650", ilk: "06:00", son: "00:00" },
  { id: 2, ad: "T1", uzun: 'Kabataş - <b>Bağcılar</b> Tramvay Hattı', renk: "#002e6d", ilk: "06:00", son: "00:00" },
  { id: 3, ad: "F1", uzun: "Taksim - Kabataş Füniküler Hattı", renk: "#8a8a8a" },
  { id: 4, ad: "TF1", uzun: "Maçka - Taşkışla Teleferik Hattı", renk: "#7a5c00" },
];

test("raylı liste: gruplar i18n, satırlar gerçek düğme, Marmaray tek kaynaktan sayılır", async (t) => {
  const lang = getLang();
  t.after(() => setLang(lang));
  stub(t, API.metro, {
    hatlar: async () => LINES,
    durum: async () => [{ hatId: 1, hat: "M2", metin: "Gecikme" }],
  });
  const S = { rayliArama: "" };
  const view = createRailView(S, mc, callbacks);

  setLang("tr");
  const tr = await view.renderList();
  for (const heading of ["Marmaray", "Metro", "Tramvay", "Füniküler", "Teleferik"]) {
    assert.match(tr, new RegExp(`<h2>${heading}</h2>`));
  }
  assert.match(tr, new RegExp(`${MARMARAY_STATIONS.length} istasyon`));
  assert.match(tr, /<button type="button" class="kart satir tik" data-rhat="MR">/);
  assert.match(tr, /<button type="button" class="kart satir tik" data-rhat="1">/);
  assert.match(tr, /durum-rozet uyari">Duyuru var</);
  assert.match(tr, /Kabataş - &lt;b&gt;Bağcılar&lt;\/b&gt;/);
  assert.doesNotMatch(tr, /role="button"|tabindex=|<div class="kart satir tik"|<b>Bağcılar/);
  assert.match(tr, /--line-color:/);

  setLang("en");
  const en = await view.renderList();
  for (const heading of ["Marmaray", "Metro", "Tram", "Funicular", "Cable Car"]) {
    assert.match(en, new RegExp(`<h2>${heading}</h2>`));
  }

  S.rayliArama = "zzzz-yok";
  setLang("tr");
  const none = await view.renderList();
  assert.match(none, /class="bos"[^>]*>Eşleşen raylı sistem hattı bulunamadı\./);
  assert.doesNotMatch(none, /data-rhat=/);
});

test("Marmaray hattı ve istasyonu: li içinde düğme, sıra kimliğiyle açılır", async (t) => {
  // Kalkışlar saate bağlıdır: Marmaray gece kapalıyken yön satırları çıkmaz. Gündüz saatine sabitle.
  freezeTime(t);
  const lang = getLang();
  t.after(() => setLang(lang));
  setLang("tr");
  stub(t, API.metro, { hatlar: async () => LINES, istasyonlar: async () => [] });
  const view = createRailView({ ben: null }, mc, callbacks);

  const line = await view.renderLine({ id: "MR" }, false);
  const items = line.match(/<li class="durak-satir"><button type="button" class="durak-btn tik" data-ist="mr:\d+">/g) || [];
  assert.equal(items.length, MARMARAY_STATIONS.length);
  assert.match(line, /data-ist="mr:11"><span>Pendik<\/span>/);
  assert.doesNotMatch(line, /role="button"|tabindex=/);

  const byIndex = await view.renderStation({ id: "mr:11" }, false, 1);
  assert.match(byIndex, /Pendik/);
  assert.match(byIndex, /Halkalı yönü/);
  assert.match(byIndex, /Gebze yönü/);
  const byName = await view.renderStation({ id: "mr:Pendik" }, false, 1);
  assert.match(byName, /Halkalı yönü/);
  const missing = await view.renderStation({ id: "mr:Yok" }, false, 1);
  assert.match(missing, /İstasyon bulunamadı\./);
});

test("vapur liste: grup çipleri, iskele kartı düğmeleri ve boş durum", async (t) => {
  const lang = getLang();
  t.after(() => setLang(lang));
  setLang("tr");
  stub(t, API.vapur, {
    hatlar: async () => [
      { ad: 'KADIKÖY - "KARAKÖY"', url: "https://example.test/hat/1?a=1&b=2", grup: "İstanbul İçi" },
      { ad: "BOSTANCI - ADALAR", url: "https://example.test/hat/2", grup: "Adalar" },
    ],
  });
  const S = { vapurGrup: "Tümü", vapurArama: "" };
  const view = createFerryView(S, mc, callbacks);

  const all = await view.renderList({}, false);
  assert.match(all, /<button type="button" class="cip aktif" aria-pressed="true" data-vapur-grup="Tümü">Tümü<\/button>/);
  assert.match(all, /<button type="button" class="cip" aria-pressed="false" data-vapur-grup="Adalar">Adalar<\/button>/);
  assert.match(all, /<button type="button" class="kart satir tik iskele-kart" data-vhat="https:\/\/example\.test\/hat\/1\?a=1&amp;b=2">/);
  assert.match(all, /&quot;Karaköy&quot;/i);
  assert.equal((all.match(/data-vhat=/g) || []).length, 2);
  assert.doesNotMatch(all, /role="button"|tabindex=/);

  S.vapurGrup = "Adalar";
  const islands = await view.renderList({}, false);
  assert.equal((islands.match(/data-vhat=/g) || []).length, 1);
  assert.match(islands, /aria-pressed="true" data-vapur-grup="Adalar"/);

  S.vapurArama = "yok-böyle-hat";
  const none = await view.renderList({}, false);
  assert.match(none, /class="bos"[^>]*>Eşleşen vapur hattı bulunamadı\./);
});
