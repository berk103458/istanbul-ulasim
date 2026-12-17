// Durak panosu: bir veri kaynağı askıda kalsa da iskelette kalmaz; elde olan hemen çizilir.
import assert from "node:assert/strict";
import test from "node:test";
import { API } from "../../src/core/api.js";
import { renderBusBoard } from "../../src/views/stopDetail/bus.js";

const never = () => new Promise(() => {});
const budget = { catalog: 30, schedule: 30, line: 40, fallback: 30 };

function setup({ trTimes = never, konum = never, hatHazirla } = {}) {
  const saved = { tr: API.transitous?.durakSaatleri, duy: API.iett.duyurular, konum: API.iett.konum };
  API.transitous.durakSaatleri = trTimes;
  API.iett.duyurular = async () => [];
  API.iett.konum = konum;
  const restore = () => { API.transitous.durakSaatleri = saved.tr; API.iett.duyurular = saved.duy; API.iett.konum = saved.konum; };
  const govde = { innerHTML: "<div class=\"skeleton skeleton-kart\"></div>", paints: 0 };
  const args = {
    S: { favoriler: [] },
    mc: {
      hatHazirla: hatHazirla || (async () => ({ duraklar: { G: [{ kod: "1" }, { kod: "214432", ad: "KÖYİÇİ" }, { kod: "9", ad: "YEŞİLTEPE" }] } })),
      konumIsle() {},
      yaklasanOtobusler: () => [{ t: { dakika: 4 }, bus: { kapino: "A-1" } }],
    },
    stop: { kod: "214432", id: "tr-1", hatlar: ["9ÇN", "11ÇB"] },
    govde,
    isStale: () => false,
    updateModalDirection() {},
    initialDirLabel: "Yeşiltepe yönü",
    widget: {},
    publishWidgetEtas() {},
    bindModalNavigation() { govde.paints++; },
    budget,
  };
  return { args, govde, restore };
}

test("tüm kaynaklar askıda kalsa da pano bütçe içinde iskeletten çıkar", async () => {
  const { args, govde, restore } = setup({ hatHazirla: never });
  try {
    const t0 = Date.now();
    await renderBusBoard(args);
    assert.ok(Date.now() - t0 < 1000, "bütçe aşıldı");
    assert.doesNotMatch(govde.innerHTML, /skeleton/);
    assert.match(govde.innerHTML, /9ÇN/);
  } finally { restore(); }
});

test("tarife gelmese de canlı otobüs gelince pano onu gösterir", async () => {
  const { args, govde, restore } = setup({ konum: async () => [] });
  try {
    await renderBusBoard(args);
    assert.doesNotMatch(govde.innerHTML, /skeleton|data-canli-yukleniyor/);
    assert.match(govde.innerHTML, /4/);
    assert.ok(govde.paints >= 2, "ilk çizim canlı veriyi beklemeden yapılmalı");
  } finally { restore(); }
});

test("Transitous kimliği olmayan durak koordinattan eşleşip tarife kalkışlarını gösterir", async () => {
  const saved = { y: API.transitous.yakinDuraklar };
  const { args, govde, restore } = setup({
    konum: async () => [],
    trTimes: async (id) => (id === "tr-kod" ? [{ hat: "131Y", yon: "YEŞİLTEPE", kalkisISO: new Date(Date.now() + 20 * 60000).toISOString(), canli: false }] : []),
    hatHazirla: async () => ({ duraklar: {} }),
  });
  API.transitous.yakinDuraklar = async () => [{ stopId: "tr-yakin", kod: "999" }, { stopId: "tr-kod", kod: "214432" }];
  args.stop = { kod: "214432", lat: 41.03446, lon: 29.17493, hatlar: ["131Y"] };
  try {
    await renderBusBoard(args);
    assert.match(govde.innerHTML, /131Y/);
    assert.match(govde.innerHTML, /YEŞİLTEPE/);
  } finally { restore(); API.transitous.yakinDuraklar = saved.y; }
});

test("kapalı hat (T3) durak panosunda uyarıyla görünür, kalkış satırı ve sorgusu atlanır", async () => {
  const istenen = [];
  const sonra = (dk) => new Date(Date.now() + dk * 60000).toISOString();
  const { args, govde, restore } = setup({
    konum: async () => [],
    trTimes: async () => [
      { hat: "T3", yon: "MODA", kalkisISO: sonra(12), canli: false },
      { hat: "9ÇN", yon: "YEŞİLTEPE", kalkisISO: sonra(15), canli: false },
    ],
    hatHazirla: async (hat) => { istenen.push(hat); return { duraklar: {} }; },
  });
  args.stop = { kod: "214432", id: "tr-1", hatlar: ["T3", "9ÇN"] };
  try {
    await renderBusBoard(args);
    assert.match(govde.innerHTML, /class="duyuru stop-closure"/);
    assert.match(govde.innerHTML, /YEŞİLTEPE/);
    assert.doesNotMatch(govde.innerHTML, /MODA/, "kapalı hattın kalkışı listelenmemeli");
    assert.ok(!istenen.includes("T3"), "kapalı hat için tarife/canlı sorgusu yapılmamalı");
  } finally { restore(); }
});
