import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { FERRY_CANCELLATIONS_URL } from "../../src/engines/disruptionEngine.js";
import { getLang, setLang } from "../../src/i18n/index.js";
import { createDisruptionView } from "../../src/views/disruptionView.js";

const page = { tur: "kesinti" };
const healthy = { iett: "ok", metro: "ok", tkm: "ok" };
const fixture = (load, options = {}) => createDisruptionView({
  baslikHTML: (title, _back, action) => `<h2>${title}</h2>${action}`,
  sayfa: () => page,
  panelYenile: () => {},
}, { load, now: () => new Date("2026-11-27T22:30:00Z"), storage: memoryStorage(), ...options });

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return { data, get: async (key) => data[key], set: async (key, value) => { data[key] = value; } };
}

test("kaynaklar ayrı listelenir, duyuru metni güvenle kaçışlanır; yalnız kayıt saati yazılır", async () => {
  const view = fixture(async () => ({
    items: [
      { source: "iett", lineCode: '11ÜS"&', title: "<b>Hat</b>", message: '<img src=x onerror="x()">', kind: "cancellation", updatedAt: "17:59" },
      { source: "metro", lineCode: "M5", title: "M5", message: "Teknik arıza", kind: "interruption" },
      { source: "tkm", title: "Bakım", message: "Sağ şerit kapalı", kind: "traffic", endsAt: "21:59" },
    ],
    sources: healthy,
  }));
  await view.refresh();
  const html = view.render(page, false);
  for (const source of Object.keys(healthy)) assert.match(html, new RegExp(`data-disruption-source="${source}"`));
  // Hat kodu artık hat rozetinde, başlık ayrı satırda; ikisi de kaçışlı.
  assert.match(html, /<span class="rozet" style="--line-color:[^"]*">11ÜS&quot;&amp;<\/span>/);
  assert.match(html, /<h4>&lt;b&gt;Hat&lt;\/b&gt;<\/h4>/);
  assert.doesNotMatch(html, /<h4>M5<\/h4>/);
  assert.match(html, /&lt;img src=x onerror=&quot;x\(\)&quot;&gt;/);
  assert.doesNotMatch(html, /<img|<b>|21:59/);
  // Madde 5: İETT kayıt saati gösterilir (API tarih vermez; tarih uydurulmaz) + cihazda ilk görülme.
  assert.match(html, /Kayıt 17:59 · ilk görüldü 28\.11 01:30/);
  assert.match(html, /Teknik arıza/);
  assert.match(html, /Sağ şerit kapalı/);
});

test("duyurular önem sırasına dizilir, tür rozeti alır ve kaynak çipleriyle süzülür", async () => {
  const view = fixture(async () => ({
    items: [
      { source: "iett", lineCode: "500T", title: "500T", message: "Genel bilgilendirme", kind: "advisory" },
      { source: "iett", lineCode: "34AS", title: "34AS", message: "Sefer yapılamıyor", kind: "cancellation" },
      { source: "iett", lineCode: "15F", title: "15F", message: "Güzergâh değişti", kind: "reroute" },
      { source: "tkm", title: "Kaza", message: "Sol şerit kapalı", kind: "traffic" },
    ],
    sources: healthy,
  }));
  await view.refresh();
  const all = view.render(page, false);
  const order = ["Sefer yapılamıyor", "Güzergâh değişti", "Genel bilgilendirme"].map((text) => all.indexOf(text));
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "iptal → güzergâh → duyuru sırası");
  assert.match(all, /data-disruption-kind="cancellation" data-severity="high"/);
  assert.match(all, /data-disruption-kind="reroute" data-severity="medium"/);
  assert.match(all, /data-disruption-kind="advisory" data-severity="low"/);
  assert.match(all, /durum-rozet hata">Sefer iptali</);
  assert.match(all, /durum-rozet uyari">Trafik olayı</);
  assert.match(all, /role="group" aria-label="Duyuruları türe göre süz"/);
  assert.match(all, /<button type="button" class="cip aktif" aria-pressed="true" data-disruption-filter="all">Tümü \(4\)<\/button>/);
  assert.match(all, /aria-pressed="false" data-disruption-filter="iett">Otobüs \(3\)<\/button>/);
  assert.match(all, /data-disruption-filter="metro">Raylı \(0\)<\/button>/);
  assert.match(all, /data-disruption-filter="tkm">Trafik \(1\)<\/button>/);
  // Durum satırı (canlı bölgeye kopyalanan metin) süzgeçten bağımsızdır ve sonuçlardan önce gelir.
  assert.ok(all.indexOf("data-disruption-status") < all.indexOf("data-disruption-filter"));

  view.setFilter("tkm");
  const traffic = view.render(page, false);
  assert.match(traffic, /data-disruption-source="tkm"/);
  assert.doesNotMatch(traffic, /data-disruption-source="iett"|Sefer yapılamıyor/);
  assert.match(traffic, /Duyuru sayısı 4/);
  assert.match(traffic, /aria-pressed="true" data-disruption-filter="tkm"/);

  view.setFilter("metro");
  const none = view.render(page, false);
  assert.doesNotMatch(none, /data-disruption-source=/);
  assert.match(none, /class="bos"><div>Bu filtreyle eşleşen duyuru yok\.<\/div>/);
  assert.match(none, /<button type="button" class="btn kucuk" data-disruption-filter="all">Tümünü göster<\/button>/);

  view.setFilter("<script>");
  assert.equal(view.getFilter(), "all");
});

test("duyuru yokken süzgeç çipleri gösterilmez", async () => {
  const view = fixture(async () => ({ items: [], sources: healthy }));
  await view.refresh();
  assert.doesNotMatch(view.render(page, false), /data-disruption-filter/);
});

test("kısmi kaynak hatası eldeki kayıtları korur ve boş sonuçtan ayrılır", async () => {
  const partial = { ...healthy, metro: "error" };
  const cases = [
    [partial, [{ source: "iett", message: "Sefer iptal", kind: "cancellation" }], /Bazı kaynaklara ulaşılamadı \(Metro İstanbul\).*Sefer iptal/s, /Erişilebilen kaynaklar/],
    [partial, [], /Bazı kaynaklara ulaşılamadı.*Erişilebilen kaynaklar/s, /İETT, Metro İstanbul ve TKM güncel/],
    [healthy, [], /İETT, Metro İstanbul ve TKM güncel duyuru bildirmedi/, /ulaşılamadı/],
    [{}, [], /İETT, Metro İstanbul ve TKM duyurularına ulaşılamadı/, /güncel duyuru bildirmedi/],
  ];
  for (const [sources, items, expected, unexpected] of cases) {
    const view = fixture(async () => ({ sources, items }));
    await view.refresh();
    const html = view.render(page, false);
    assert.match(html, expected);
    assert.doesNotMatch(html, unexpected);
  }
});

test("yükleme sırasında yerel düğme ve resmi bağlantılar kullanılabilir, istekler yinelenmez", async () => {
  let settle;
  let requests = 0;
  let redraws = 0;
  let current = page;
  const view = createDisruptionView({
    baslikHTML: (title, _back, action) => `<h2>${title}</h2>${action}`,
    sayfa: () => current,
    panelYenile: () => { redraws++; },
  }, { load: () => {
    requests++;
    return new Promise((resolve) => { settle = resolve; });
  }, now: () => new Date("2026-11-27T22:30:00Z") });
  const loading = view.render(page, true);
  assert.match(loading, /<button type="button".*data-kesinti-yenile.*aria-disabled="true"/);
  assert.doesNotMatch(loading, /data-kesinti-yenile[^>]*\sdisabled(?:\s|>)/);
  assert.match(loading, /aria-busy="true"/);
  assert.ok(loading.includes(`href="${FERRY_CANCELLATIONS_URL}" target="_blank" rel="noopener noreferrer"`));
  const pending = view.refresh();
  assert.equal(view.refresh(), pending);
  await Promise.resolve();
  assert.equal(requests, 1);
  settle({ items: [], sources: healthy });
  await pending;
  assert.equal(redraws, 1);
  assert.match(view.render(page, false), /data-kesinti-yenile.*aria-disabled="false"/);

  const retry = view.refresh();
  await Promise.resolve();
  current = { tur: "yakin" };
  settle({ items: [], sources: healthy });
  await retry;
  assert.equal(redraws, 1);
});

test("gece görünümü İstanbul hizmet günüyle döner, saatleri operatöre bırakır ve iki dilde çalışır", async (testContext) => {
  const previous = getLang();
  testContext.after(() => setLang(previous));
  const load = async () => ({ items: [], sources: healthy });
  const view = fixture(load);
  await view.refresh();
  const tr = view.render(page, false);
  assert.match(tr, /27 Kasım 2026 Cuma/);
  assert.match(tr, /Seyrantepe/);
  assert.match(tr, /Cumartesiyi izleyen gece · KM13, UM73/);
  assert.match(tr, /data-disruption-link="ferry-768"/);
  assert.match(tr, /data-disruption-link="ferry-770"/);
  assert.doesNotMatch(tr, /\b\d{1,2}:\d{2}\b/);

  setLang("en");
  const en = view.render(page, false);
  assert.match(en, /Friday, November 27, 2026/);
  assert.match(en, /Night transport/);
  assert.match(en, /operator's timetable|operator&#39;s timetable/);
  assert.doesNotMatch(en, />disruption\./);

  const outOfSeason = fixture(load, { now: () => new Date("2027-08-01T10:00:00Z") });
  await outOfSeason.refresh();
  const offSeason = outOfSeason.render(page, false);
  assert.match(offSeason, /No verified night timetable/);
  assert.doesNotMatch(offSeason, /data-disruption-link="ferry-(768|770)"/);
  assert.ok(offSeason.includes(FERRY_CANCELLATIONS_URL));
});

test("panel, yerel gezinme düğmesi ve kalıcı durum bölgesiyle açılır", () => {
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  assert.match(html, /<button type="button" data-sekme="kesinti">/);
  assert.match(html, /<div id="disruptionStatus" class="sr-only" role="status">/);
});

// Madde 5: tarih-saat, yeni→eski sıralama, gruplama, geçmiş seferler ve hat sessize alma.
import { groupNotices, isTripPast, parseNoticeTime, parseTripTime, updateFirstSeen } from "../../src/core/disruptionFormat.js";

test("duyuru saati ve sefer saati ayrıştırılır; tarih uydurulmaz", () => {
  assert.equal(parseNoticeTime("Kayit Saati: 16:07"), "16:07");
  assert.equal(parseNoticeTime("7:05"), "07:05");
  assert.equal(parseNoticeTime("2026-12-02T09:41:00+03:00"), "09:41");
  assert.equal(parseNoticeTime("Kayit Saati:"), null);
  assert.equal(parseNoticeTime("25:00"), null);
  assert.equal(parseTripTime("AVCILAR dan Saat 07:38 de hareket etmesi planlanan seferimiz yapılamayacaktır."), "07:38");
  assert.equal(parseTripTime("Saat 7.05'te"), "07:05");
  assert.equal(parseTripTime("Güzergâh değişti"), null);
  // 2026-11-27T22:30Z = İstanbul 01:30 (28.11): 07:38 henüz geçmedi, 01:00 geçti.
  const now = new Date("2026-11-27T22:30:00Z");
  assert.equal(isTripPast("07:38", now), false);
  assert.equal(isTripPast("01:00", now), true);
});

test("ilk görülme kalıcıdır; yayından kalkan duyuru 3 gün sonra unutulur", () => {
  const a = { id: "a" }; const b = { id: "b" };
  const first = updateFirstSeen(null, [a], 1000);
  assert.deepEqual(first, { a: 1000 });
  const second = updateFirstSeen(first, [a, b], 5000);
  assert.deepEqual(second, { a: 1000, b: 5000 });
  assert.deepEqual(updateFirstSeen(second, [b], 5000 + 4 * 86400000), { b: 5000 });
});

test("aynı hat + tür duyuruları gruplanır, tekrarlar tekilleşir, geçmiş seferler sona gider", () => {
  const now = new Date("2026-12-02T09:00:00Z"); // İstanbul 12:00
  const iptal = (saat, kayit) => ({ source: "iett", lineCode: "142", kind: "cancellation",
    message: `AVCILAR dan Saat ${saat} de hareket etmesi planlanan seferimiz yapılamayacaktır.`, updatedAt: `Kayit Saati: ${kayit}` });
  const groups = groupNotices([
    iptal("07:38", "07:10"),
    iptal("13:20", "11:50"),
    iptal("13:20", "11:50"),
    { source: "iett", lineCode: "500T", kind: "advisory", message: "Genel", updatedAt: "Kayit Saati: 10:00" },
    iptal("08:15", "08:00"),
    { source: "iett", lineCode: "34", kind: "cancellation", message: "Saat 06:00 seferi iptal", updatedAt: "Kayit Saati: 05:30" },
  ], { now });
  assert.deepEqual(groups.map((g) => g.lineCode), ["142", "500T", "34"]);
  const [g142] = groups;
  assert.equal(g142.items.length, 3, "aynı metin tek satır");
  assert.deepEqual(g142.items.map((i) => i.tripTime), ["13:20", "08:15", "07:38"], "etkin önce, sonra yeni→eski");
  assert.deepEqual(g142.items.map((i) => i.past), [false, true, true]);
  assert.equal(g142.past, false);
  assert.equal(groups[2].past, true, "tamamı geçmiş grup en sonda");
});

test("Kesinti ekranı grubu katlar, geçmişi ayırır ve sessize alınan hattı gizler", async () => {
  const storage = memoryStorage();
  const view = fixture(async () => ({
    items: [
      { id: "1", source: "iett", lineCode: "142", title: "142", kind: "cancellation", message: "Saat 07:38 de hareket edecek sefer yapılamayacaktır.", updatedAt: "Kayit Saati: 07:10" },
      { id: "2", source: "iett", lineCode: "142", title: "142", kind: "cancellation", message: "Saat 23:50 de hareket edecek sefer yapılamayacaktır.", updatedAt: "Kayit Saati: 11:50" },
      { id: "3", source: "iett", lineCode: "34", title: "34", kind: "cancellation", message: "Saat 00:30 seferi yapılamayacaktır.", updatedAt: "Kayit Saati: 00:10" },
    ],
    sources: healthy,
  }), { storage, now: () => new Date("2026-12-02T09:00:00Z") });
  await view.refresh();
  let html = view.render(page, false);
  assert.match(html, /class="disruption-card disruption-group"[\s\S]*<details>[\s\S]*2 duyuru · 1 etkin/);
  assert.match(html, /<details class="disruption-past-list">\s*<summary>Geçmiş seferler \(1\)<\/summary>/);
  assert.match(html, /data-duyuru-sessiz="142" aria-label="142 duyurularını gizle"/);
  assert.ok(storage.data.duyuruIlkGorulme["1"] > 0, "ilk görülme saklanır");

  view.toggleMute("142");
  html = view.render(page, false);
  assert.doesNotMatch(html, /data-duyuru-sessiz="142"/);
  assert.match(html, /Gizlenen hatlar: 142 \(1 duyuru\)/);
  assert.deepEqual(storage.data.duyuruSessiz, ["142"]);

  // Tercih kalıcı: yeni görünüm aynı depodan okur.
  const again = fixture(async () => ({ items: [], sources: healthy }), { storage });
  await again.refresh();
  assert.equal(again.isMuted("142"), true);
  again.unmuteAll();
  assert.deepEqual(storage.data.duyuruSessiz, []);
});

import { orderAnnouncements, renderAnnouncementsHTML } from "../../src/views/stopDetail/announcements.js";

test("durak detayı duyuruları: tekrarsız, yeni→eski, okunur kayıt saati", () => {
  const items = [
    { hat: "11ÇB", mesaj: "A", saat: "Kayit Saati: 04:05" },
    { hat: "11ÇB", mesaj: "B", saat: "Kayit Saati: 16:07" },
    { hat: "11ÇB", mesaj: "A", saat: "Kayit Saati: 04:05" },
    { hat: "9ÇN", mesaj: "C" },
  ];
  assert.deepEqual(orderAnnouncements(items).map((a) => a.mesaj), ["B", "A", "C"]);
  const html = renderAnnouncementsHTML(items);
  assert.match(html, /Kayıt 16:07/);
  assert.doesNotMatch(html, /Kayit Saati/);
});

test("uzun süreli kapanışlar canlı yüklemeyi beklemeden listelenir, bitince kalkar", async () => {
  const closures = [{ hat: "T3", baslangic: "2026-10-19", bitis: null, metin: { tr: "T3 <kapalı>.", en: "T3 closed." }, kaynak: "NTV" }];
  const view = fixture(() => new Promise(() => {}), { closures });
  const html = view.render(page, true);
  assert.match(html, /data-disruption-closures/);
  assert.match(html, /data-line-closure="T3"/);
  assert.match(html, /T3 &lt;kapalı&gt;\./);
  assert.match(html, /19 Ekim 2026 tarihinden beri · Kaynak: NTV/);
  // Kapanış bölümü canlı sonuçlardan önce gelir.
  assert.ok(html.indexOf("data-disruption-closures") < html.indexOf(`id="disruptionResults"`));
  const ended = fixture(() => new Promise(() => {}), { closures: [{ ...closures[0], bitis: "2026-11-01" }] });
  assert.doesNotMatch(ended.render(page, true), /data-disruption-closures/);
});
