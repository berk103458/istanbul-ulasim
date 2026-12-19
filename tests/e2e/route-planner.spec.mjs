import assert from "node:assert/strict";
// Route planner on the production build with a mocked network (port of
// tests/browser/route-planner.mjs): accessibility preference, fares, schedule labels, route
// detail and Park & Ride. English runs with a delayed worker answer, Turkish with the route
// worker unavailable (main-thread fallback).
import { expect, test } from "@playwright/test";
import { json, openApp, trackPageErrors } from "./helpers.mjs";

const start = { ad: "Fixture Origin", lat: 41.01, lon: 28.93 };
const end = { ad: "Fixture Destination", lat: 41.01, lon: 28.95 };
const lines = ["T3", "M4", "T1"];

test.use({ geolocation: { latitude: start.lat, longitude: start.lon } });

const handlers = [
  ({ url, upstream }) => {
    if (upstream.endsWith("/ispark/Park")) {
      return json(
        [3401, 3404].map((parkID, index) => ({ parkID, capacity: 100, emptyCapacity: 12, isOpen: 1 - index, workHours: "24 Saat" })),
        { "x-proxy-cache": "MISS" },
      );
    }
    if (upstream.includes("/ispark/ParkDetay")) {
      const parkID = Number(new URL(upstream).searchParams.get("id"));
      return json([{
        parkID, capacity: 100, emptyCapacity: 12, workHours: "24 Saat",
        updateDate: parkID === 3401 ? "27.11.2026 11:55:00" : "27.11.2026 10:30:00",
      }]);
    }
    if (upstream.startsWith("https://api.transitous.org/api/v1/plan?")) {
      const plan = new URL(upstream);
      const matchesFixture =
        plan.searchParams.get("fromPlace") === `${start.lat},${start.lon}` &&
        plan.searchParams.get("toPlace") === `${end.lat},${end.lon}`;
      const legs = [{
        mode: "WALK",
        from: { ...start, name: start.ad },
        to: { ...end, name: end.ad },
        startTime: "2026-11-27T09:00:00Z",
        endTime: "2026-11-27T09:25:00Z",
        distance: 1700,
      }];
      return json({ itineraries: matchesFixture ? [{ legs }] : [] });
    }
    if (upstream.includes("GetLines")) {
      return json({ Success: true, Data: lines.map((Name, i) => ({ Id: i + 1, Name, Order: i })) });
    }
    if (upstream.includes("GetStations")) {
      return json({
        Success: true,
        Data: lines.flatMap((LineName, i) =>
          [start, end].map((p, j) => ({
            Id: i * 10 + j + 1, LineId: i + 1, LineName, Order: j + 1, Name: p.ad,
            DetailInfo: { Latitude: p.lat, Longitude: p.lon },
          }))),
      });
    }
    if (upstream.includes("GetDirectionById")) {
      return json({ Success: true, Data: [{ DirectionId: 1, DirectionName: "Fixture Destination" }] });
    }
    if (upstream.includes("GetTimeTable")) {
      return json({ Success: true, Data: [{ LastStation: "Fixture Destination", TimeInfos: { Times: ["12:10"] } }] });
    }
    // A bus network without lines and no ferries: only the three rail fixtures can be routed.
    if (url.pathname.endsWith("/iett-ag.json")) {
      return json({ hatlar: Array.from({ length: 101 }, () => ({ yon: {} })), duraklar: {} });
    }
    if (url.pathname.endsWith("/vapur.json")) return json([]);
    return undefined;
  },
];

for (const lang of ["en", "tr"]) {
  const scenario = lang === "en" ? "geciken worker yanıtı" : "worker yok, ana iş parçacığında rota";
  test(`rota planlayıcı (${lang}): erişilebilirlik, ücret, tarife etiketi, Park & Ride — ${scenario}`, async ({ page }) => {
    const errors = trackPageErrors(page);
    await page.addInitScript((lang) => {
      window.searches = [];
      const NativeWorker = Worker;
      window.Worker = class extends NativeWorker {
        constructor(url, options) {
          if (lang === "tr" && new URL(url, location.href).pathname.includes("/router.worker")) {
            throw new Error("Simulated route worker unavailable");
          }
          super(url, options);
        }
        postMessage(message) {
          if (message.type === "COMPUTE") {
            const opt = message.payload.opt;
            // Set JSON'a boş nesne olarak düşer; karşılaştırma için diziye çevrilir.
            window.searches.push(opt.yasakHat ? { ...opt, yasakHat: [...opt.yasakHat] } : opt);
            if (window.holdNext) {
              window.holdNext = false;
              const receive = this.onmessage;
              this.onmessage = (event) => {
                if (event.data.id !== message.id) return receive(event);
                this.onmessage = receive;
                window.releaseSearch = () => receive(event);
              };
            }
          }
          return super.postMessage(message);
        }
      };
    }, lang);
    await openApp(page, { lang, handlers, storage: { savedPlaces: { ev: end } } });

    await page.locator("#sekmeler [data-sekme=rota]").click();
    // Erişilebilir rota tercihi "Tercihler" panelinde; panel açık kalır (yeniden çizimde korunur).
    await page.locator("[data-tercih-ac]").click();
    const check = page.locator("#route-accessibility-preference");
    await expect(check).not.toBeChecked();
    await page.locator("[data-kayitli=ev][data-kayitli-alan=nereye]").click();
    const card = page.locator("[data-rota]").first();
    await expect(card).toBeVisible();
    await expect(page.locator(".route-accessibility-summary")).toHaveCount(0);

    // Both ends set: the form folds into one line, results start right below it.
    await expect(page.locator(".rota-ozet")).toBeVisible();
    await expect(page.locator("[data-rotabul]")).toHaveCount(0);

    // Step-free preference: toggled with the keyboard, the search repeats by itself ("Rota Bul" yok).
    if (lang === "en") await page.evaluate(() => (window.holdNext = true));
    await check.focus();
    await page.keyboard.press("Space");
    await expect(check).toBeChecked();
    if (lang === "en") {
      // A late worker answer still lands with the options it was started with.
      await page.waitForFunction(() => window.releaseSearch);
      await page.evaluate(() => window.releaseSearch());
    }
    await expect(card).toBeVisible();
    const verified = lang === "en" ? "Published access information available" : "Yayımlanmış erişim bilgisi var";
    const unknown = lang === "en" ? "Access information incomplete" : "Erişim bilgisi eksik";
    await expect(card).toContainText("T1");
    await expect(card).toContainText(verified);
    await expect(page.locator("#icerik")).toContainText(unknown);
    const cards = page.locator("[data-rota]");
    expect((await cards.allTextContents()).join(" ")).not.toMatch(/T3/);

    // "Cheapest" re-orders but keeps the same set of routes; the walk-only option comes first.
    // Option labels ("Fastest", "By ferry") come from the route data, so they move with their card.
    const cardTexts = () => cards.evaluateAll((els) => els.map((el) => el.textContent.replace(/\s+/g, " ").trim()).sort());
    const before = await cardTexts();
    // Full sort list and card type sit in a closed disclosure below the options.
    await page.locator("[data-sirala-ac]").click();
    const cheapest = page.locator("[data-rfiltre=cheapest]");
    await cheapest.focus();
    await page.keyboard.press("Space");
    await expect(cheapest).toHaveAttribute("aria-pressed", "true");
    expect(await cardTexts()).toEqual(before);
    // The first option is the selected one (light accent tint) after re-sorting too.
    await expect(card).toHaveClass(/\bsecili\b/);
    // Yalnız yürüyüş seçeneği ücretsizdir: ücret satırı yerine "yalnız yürüyüş" yazar (0 ₺ gösterilmez).
    await expect(card).toContainText(lang === "en" ? "walk only" : "yalnız yürüyüş");
    await expect(card).not.toContainText("₺");
    expect((await cards.allTextContents()).join(" ")).toMatch(lang === "en" ? /Scheduled 12:10/ : /Tarife 12:10/);
    await expect(page.locator("[data-rota] .canli")).toHaveCount(0);

    // Pressing the active card-type chip again clears the selection (full fare, nothing pressed).
    const fullChip = page.locator("#ucretKartSecici [data-kart-tipi=tam]");
    await expect(fullChip).toHaveAttribute("aria-pressed", "true");
    await fullChip.click();
    await expect(fullChip).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator('#ucretKartSecici [aria-pressed="true"]')).toHaveCount(0);
    await fullChip.click();
    await expect(fullChip).toHaveAttribute("aria-pressed", "true");

    // The card's keyboard target is the real button inside it; the detail has a back button.
    await cards.filter({ hasText: "T1" }).first().locator("button.kart-dugme").focus();
    await page.keyboard.press("Enter");
    const back = page.locator("[data-geri]:visible");
    await expect(back).toBeVisible();
    await expect(page.locator(".route-accessibility-summary p").first()).toContainText(verified);
    expect(await page.locator(".route-accessibility-summary a").count()).toBeGreaterThanOrEqual(3);
    // On the route detail the visible banner heading is the page's only h1.
    await expect(page.locator("h1").filter({ visible: true })).toHaveCount(1);
    // The fare summary can be hidden and shown again; the choice is kept.
    await page.locator("[data-ucret-gizle]").click();
    await expect(page.locator("[data-ucret-goster]")).toBeFocused();
    await expect(page.locator("#rotaUcretKart [data-kart-tipi]")).toHaveCount(0);
    await page.locator("[data-ucret-goster]").click();
    await expect(page.locator("[data-ucret-gizle]")).toBeFocused();
    // A stop name in a step shows that stop on the map with a popup.
    const stopLink = page.locator(".route-legs [data-rota-durak]").first();
    const stopName = (await stopLink.textContent()).trim();
    await stopLink.click();
    await expect(page.locator(".stop-map-popup-title")).toHaveText(stopName);
    await back.click();

    await check.uncheck();
    await expect(card).toBeVisible();
    await expect(page.locator(".route-accessibility-summary")).toHaveCount(0);
    await card.locator("button.kart-dugme").focus();
    await page.keyboard.press("Space");
    await expect(back).toBeVisible();
    await expect(page.locator(".route-accessibility-summary")).toHaveCount(0);
    if (lang === "en") {
      const requests = await page.evaluate(() => window.searches);
      // Tarife tablosu (seferler) her aramaya eklenir; tarife yüklenince aynı arama bir tur yinelenebilir.
      const prefs = requests
        .map(({ seferler, ...o }) => (assert.equal(typeof seferler, "object"), JSON.stringify(o)))
        .filter((o, i, l) => i === 0 || o !== l[i - 1]);
      expect(prefs.slice(-2).map((o) => JSON.parse(o))).toEqual([
        { accessible: true, yasakHat: ["T3"] },
        { yasakHat: ["T3"] },
      ]); // FIXED_TIME'da T3 kapalı (shared/lineClosures.js): worker'a yasak hat olarak gider.
    }
    await back.click();

    // Park & Ride: open/closed facilities, fresh/stale occupancy, filter, pick as origin.
    await page.locator("[data-route-park-ride-toggle]").focus();
    await page.keyboard.press("Enter");
    const openPark = page.locator('[data-pr-park-id="3401"]');
    const closedPark = page.locator('[data-pr-park-id="3404"]');
    await expect(openPark.locator("[data-pr-facility-badge=open]")).toBeVisible();
    await expect(openPark).toContainText(/Giyimkent.Tekstilkent/);
    await expect(closedPark).toContainText(/Yenimahalle/);
    await expect(openPark).toContainText("M7");
    await expect(closedPark).toContainText("M7");
    await expect(openPark.locator("[data-pr-occupancy-badge=fresh]")).toHaveCount(1);
    await expect(closedPark.locator("[data-pr-facility-badge=closed]")).toHaveCount(1);
    await expect(closedPark.locator("[data-pr-occupancy-badge=stale]")).toHaveCount(1);
    await expect(page.locator("[data-pr-walk-time=unverified]")).toHaveCount(2);
    await expect(page.locator("[data-pr-step-free=unverified]")).toHaveCount(2);
    await page.locator("[data-pr-filter=available]").focus();
    await page.keyboard.press("Space");
    await expect(closedPark).toHaveCount(0);
    await page.locator('[data-pr-select-station="3401"]').focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".rota-ozet")).toContainText(/Giyimkent/);

    expect(errors).toEqual([]);
  });
}

test("rota planlayıcı: ara durak sonuç ekranından eklenir", async ({ page }) => {
  const errors = trackPageErrors(page);
  await openApp(page, { lang: "tr", handlers, storage: { savedPlaces: { ev: end } } });
  await page.locator("#sekmeler [data-sekme=rota]").click();
  await page.locator("[data-kayitli]").first().click();
  await expect(page.locator(".rota-ozet")).toBeVisible();
  await page.locator("[data-ara-ekle]").click();
  await expect(page.locator("#yer_ara")).toBeFocused();
  await expect(page.locator("[data-ara-ekle]")).toHaveCount(0);
  expect(errors).toEqual([]);
});
