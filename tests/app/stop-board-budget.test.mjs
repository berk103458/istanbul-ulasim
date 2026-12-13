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
