// Faz 9 erişilebilirlik: işaretleme ve stil sözleşmeleri (tarayıcısız).
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { announcedLiveRegions, muteRepeatedLiveRegions, setHTMLQuietly } from "../../src/ui/liveRegions.js";
import { createRouteResults } from "../../src/views/route/results.js";
import { createRouteFare } from "../../src/views/route/fare.js";
import { renderPilotStatusPillHTML } from "../../src/map/pilotLayersController.js";

const read = (path) => fs.readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

/** Bir düğmenin içinde başka etkileşimli öğe olmamalı. */
function assertNoNestedControls(html, message) {
  for (const [, inner] of html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)) {
    assert.doesNotMatch(inner, /<(button|a|input|select|summary)\b|tabindex=|role="button"/, message);
  }
}

// --- canlı bölgeler -----------------------------------------------------------------

function fakeRegion(attrs, text) {
  const map = new Map(Object.entries(attrs));
  return {
    textContent: text,
    getAttribute: (name) => (map.has(name) ? map.get(name) : null),
    setAttribute: (name, value) => map.set(name, String(value)),
    removeAttribute: (name) => map.delete(name),
    attrs: map,
  };
}

function fakeContainer(regions) {
  return {
    regions,
    querySelectorAll(selector) {
      return this.regions.filter((el) =>
        (selector.includes("[data-live-muted]") && el.attrs.has("data-live-muted")) ||
        ["status", "alert"].includes(el.attrs.get("role")) ||
        ["polite", "assertive"].includes(el.attrs.get("aria-live")));
    },
  };
}

test("yeniden çizimde metni değişmeyen canlı bölge susturulur, değişen duyurulur", () => {
  const container = fakeContainer([
    fakeRegion({ role: "alert" }, "  Canlı konum   alınamadı "),
    fakeRegion({ role: "status" }, "3 hat yüklendi"),
  ]);
  const seen = announcedLiveRegions(container);

  // Aynı hata + değişen durum + yeni bir uyarı ile yeniden çizim.
  const sameError = fakeRegion({ role: "alert" }, "Canlı konum alınamadı");
  const changed = fakeRegion({ role: "status" }, "4 hat yüklendi");
  const fresh = fakeRegion({ role: "status", "aria-live": "polite" }, "Yeni duyuru");
  container.regions = [sameError, changed, fresh];
  muteRepeatedLiveRegions(container, seen);

  assert.equal(sameError.attrs.get("aria-live"), "off");
  assert.equal(sameError.attrs.has("role"), false, "role=alert yeniden eklenince tekrar okunur");
  assert.equal(changed.attrs.get("role"), "status");
  assert.equal(changed.attrs.has("aria-live"), false);
  assert.equal(fresh.attrs.get("aria-live"), "polite");

  // Üçüncü çizim: susturulmuş bölge hâlâ "duyurulmuş" sayılır, yine susturulur.
  const seenAgain = announcedLiveRegions(container);
  const third = fakeRegion({ role: "alert" }, "Canlı konum alınamadı");
  container.regions = [third];
  muteRepeatedLiveRegions(container, seenAgain);
  assert.equal(third.attrs.get("aria-live"), "off");

  // Hata kaybolup geri gelirse yeniden duyurulur.
  container.regions = [];
  const seenEmpty = announcedLiveRegions(container);
  const back = fakeRegion({ role: "alert" }, "Canlı konum alınamadı");
  container.regions = [back];
  muteRepeatedLiveRegions(container, seenEmpty);
  assert.equal(back.attrs.get("role"), "alert");
});

test("setHTMLQuietly innerHTML yazar; querySelectorAll olmayan kapsayıcıda da çalışır", () => {
  const plain = { innerHTML: "" };
  setHTMLQuietly(plain, "<p>x</p>");
  assert.equal(plain.innerHTML, "<p>x</p>");
  assert.equal(announcedLiveRegions(null).size, 0);
});

test("panel, yolculuk paneli ve pilot seçici yeniden çizimde canlı bölgeleri susturur", () => {
  assert.match(read("src/app/panelView.js"), /announcedLiveRegions\(ic\);\s*ic\.innerHTML = [^\n]+\n\s*muteRepeatedLiveRegions\(ic, announced\)/);
  assert.match(read("src/ui/journeyPanel.js"), /announcedLiveRegions\(container\);\s*container\.innerHTML = [^\n]+\n\s*muteRepeatedLiveRegions\(container, announced\)/);
  const pilot = read("src/map/pilotLayersController.js");
  assert.match(pilot, /setHTMLQuietly\(hostEl,/);
  assert.match(pilot, /setHTMLQuietly\(statusEl,/);
  // Satır durumları ayrı canlı bölge değil: seçicide tek .pilot-live-region var.
  assert.doesNotMatch(pilot, /class="pilot-row-status" role=/);
  assert.equal(pilot.match(/class="pilot-live-region" role="status" aria-live="polite"/g)?.length, 1);
});

test("pilot durum hapı: harita kaydıkça değişen sayılar canlı bölge değildir", () => {
  const active = renderPilotStatusPillHTML({
    activeIds: ["minibus"],
    layers: { minibus: { ok: true, visibleRoutes: 3, visibleStops: 12 } },
  });
  assert.match(active, /^<div class="pilot-status-pill">/);
  assert.doesNotMatch(active, /role=|aria-live/);
  const loading = renderPilotStatusPillHTML({ activeIds: ["minibus"], layers: { minibus: { loading: true } } });
  assert.match(loading, /role="status" aria-live="polite"/);
});

// --- rota kartı ---------------------------------------------------------------------

test("rota kartı: asıl eylem gerçek düğme, kart data-rota kancasını taşır", () => {
  const S = {
    kartTipi: "tam",
    rota: {
      filtre: "onerilen",
      sonuclar: [{
        kalkis: 600, varis: 640, sure: 40, yurumeM: 300, aktarma: 0,
        bacaklar: [
          { tur: "yuru", kalkis: 600, varis: 605 },
          { tur: "otobus", hat: "500T", renk: "#0a56e0", kalkis: 605, varis: 640 },
        ],
      }],
    },
  };
  const html = createRouteResults({ S, mc: {}, routeFare: createRouteFare(S) }).resultsHTML();
  const card = html.slice(html.indexOf('<div class="kart tik'));

  // İlk (seçili) seçenek açık vurgu zeminli satır: kart data-rota kancasını taşır.
  assert.match(card, /^<div class="kart tik rota-secenek secili" data-rota="0">/);
  assert.doesNotMatch(html, /role="button"|tabindex=/);
  // Kartın asıl eylemi gerçek <button>; erişilebilir adı bacak zincirini ve süreyi okur.
  const button = /<button type="button" class="kart-dugme rota-kart-ac" data-kart-ac="0" aria-label="([^"]*)" aria-describedby="rotaOzet0">([\s\S]*?)<\/button>/.exec(card);
  assert.ok(button, "kartın asıl eylemi gerçek <button>");
  assert.match(button[1], /500T/);
  assert.match(button[2], /<span class="sure yakin">40 <small>dk<\/small><\/span>/);
  // Karttaki zincir rozetleri düz metindir: karta dokunmak her zaman rotayı açar, hat sayfasını değil
  // (hat sayfasına geçiş rota detayındaki rozet düğmelerinden).
  assert.match(card, /<span class="zincir kompakt"><span class="rozet"[^>]*>[\s\S]*500T<\/span>/);
  assert.doesNotMatch(card, /rozet-tikla/);
  // Düğme içinde yalnız ifade (phrasing) içeriği ve başka denetim yok.
  assert.doesNotMatch(button[2], /<div\b|<button\b/);
  assertNoNestedControls(html, "rota sonuçlarında iç içe denetim olmamalı");
  // data-kart-ac olay kancası değil (yeniden çizimde odak geri yüklenir): tıklama karta düşer.
  assert.doesNotMatch(fs.readFileSync(new URL("../../src/app/viewEvents.js", import.meta.url), "utf8"), /data-kart-ac/);
  // Özet satırı düğmeyi açıklar.
  assert.match(card, /<div class="alt" id="rotaOzet0">/);
});

// --- statik kabuk, modallar, şema ----------------------------------------------------

test("statik kabuk: h1 ana bölgenin içinde, harita araçları tek adlandırılmış bölgede", () => {
  const html = read("index.html");
  assert.match(html, /<main id="panel"[^>]*>\s*<h1 id="sayfaBaslik" class="sr-only">/);
  const tools = /<section id="haritaAraclar" aria-label="Harita araçları">([\s\S]*?)<\/section>/.exec(html);
  assert.ok(tools, "harita araçları bölgesi");
  for (const hook of ['class="harita-ust-sol"', 'class="harita-ust-sag"', 'class="harita-konum"', 'id="haritaAlanAraBtn"']) {
    assert.ok(tools[1].includes(hook), hook);
  }
  // Statik kabukta role="button" yok; düğmeler gerçek <button>.
  assert.doesNotMatch(html, /role="button"/);
  const i18n = read("src/i18n/index.js");
  assert.match(i18n, /setLabel\("#haritaAraclar", "map\.toolsLabel", false\)/);
  assert.match(i18n, /setLabel\("\.harita-ust-sag", "map\.controlsLabel", false\)/);
});

test("modal başlıkları h2: sayfa h1 → modal h2 sırası atlamaz", () => {
  for (const file of ["settingsPanel.js", "placesPanel.js", "favoriteFolders.js", "stopDetail/index.js", "isparkDetail.js"]) {
    const source = read(`src/views/${file}`);
    assert.match(source, /<h2 id="modalBaslik"[^\n]*<\/h2>/, file);
    assert.doesNotMatch(source, /<h3 id="modalBaslik"/, file);
  }
});

test("görünümlerde role=\"button\" kalmaz; raylı şema ana haritada çizilir", () => {
  for (const file of ["src/views/nearbyView.js", "src/views/busView.js", "src/views/route/results.js", "src/ui/railSchematic.js"]) {
    assert.doesNotMatch(read(file), /role="button"/, file);
  }
  // Çevrimdışı raylı ekranında hat/istasyon seçimi yazarak aranan combobox + listbox ile, klavyeden yapılır.
  const rail = read("src/views/offlineRailScreen.js");
  assert.match(rail, /data-rail-station role="combobox" aria-autocomplete="list"/);
  assert.match(rail, /role="listbox" data-rail-station-list/);
  assert.match(rail, /aria-activedescendant/);
  // SVG öğesinde .click() yoktur: genel klavye etkinleştirici onu atlar.
  assert.match(read("src/views/a11y.js"), /if \(typeof btn\.click !== "function"\) return;/);
});

// --- odak ve hareket ----------------------------------------------------------------

test("outline'ı kapatan girişlerin görünür odak halkası var", () => {
  const components = read("src/styles/components.css");
  const appearance = read("src/styles/appearance.css");
  assert.match(components, /input\.giris:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--odak\)/);
  assert.match(components, /\.yer-giris:focus-within\s*\{[^}]*outline:\s*2\.5px solid var\(--odak\)/);
  assert.match(appearance, /\.home-search-row:has\(\.home-search-input:focus-visible\)\s*\{[^}]*outline:\s*2\.5px solid var\(--odak\)/);
  assert.match(appearance, /\.home-search-row:focus-within\s*\{[^}]*var\(--odak-halka\)/);
  assert.match(components, /\.kart-dugme:focus-visible\s*\{[^}]*outline:\s*2\.5px solid var\(--odak\)/);
});

test("hareket azaltma: utilities katmanında tek genel kural bütün animasyon ve geçişleri kapsar", () => {
  const css = read("src/styles/utilities.css");
  assert.match(css.trimStart().replace(/\/\*[\s\S]*?\*\//, "").trimStart(), /^@layer utilities \{/);
  const rule = /@media \(prefers-reduced-motion: reduce\) \{\s*\*,\s*\*::before,\s*\*::after \{([^}]*)\}/.exec(css);
  assert.ok(rule, "genel kural");
  assert.match(rule[1], /animation-duration:\s*0\.01ms/);
  assert.match(rule[1], /animation-iteration-count:\s*1/);
  assert.match(rule[1], /transition-duration:\s*0\.01ms/);
  assert.doesNotMatch(css, /!important/);
  // utilities son katman: katmanlı her kuralı özgüllükten bağımsız ezer.
  assert.match(read("src/styles/index.css"), /@layer [^;]*,\s*utilities;/);
});

test("kısa görünümde konum düğmesi harita kontrol grubunun soluna alınır", () => {
  assert.match(
    read("src/styles/appearance.css"),
    /@media \(max-height: 600px\) and \(max-width: 899px\) \{\s*\.harita-konum \{ right: calc\(var\(--float-inset\) \+ var\(--safe-right\) \+ 48px \+ var\(--sp-2\)\); \}/,
  );
});
