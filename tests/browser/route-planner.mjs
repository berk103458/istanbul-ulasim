import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { preview } from "vite";
// Run after npm run build. PLAYWRIGHT_MODULE can point to playwright-core/index.mjs
// in a separate install. The smoke test uses the installed Google Chrome.

const { chromium } = await import(
  process.env.PLAYWRIGHT_MODULE
    ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href
    : "playwright-core"
);
const { httpServer: server } = await preview({
  preview: { host: "127.0.0.1", port: 0 },
});
const origin = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--disable-gpu"],
  timeout: 10000,
});
const start = { ad: "Fixture Origin", lat: 41.01, lon: 28.93 };
const end = { ad: "Fixture Destination", lat: 41.01, lon: 28.95 };
const lines = ["T3", "M4", "T1"];
try {
  for (const lang of ["en", "tr"]) {
    const context = await browser.newContext({
      serviceWorkers: "block",
      geolocation: { latitude: start.lat, longitude: start.lon },
      permissions: ["geolocation"],
      timezoneId: "Europe/Istanbul",
    });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(
      ({ lang, end }) => {
        localStorage.setItem("ulasim.lang", lang);
        localStorage.setItem("ulasim.appearance", JSON.stringify({ t: Date.now(), d: { theme: "a", onboarded: true } }));
        localStorage.setItem(
          "ulasim.savedPlaces",
          JSON.stringify({ t: Date.now(), d: { ev: end } }),
        );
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
              window.searches.push(message.payload.opt);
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
      },
      { lang, end },
    );
    await page.route("**/*", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      let upstream = url.href;
      if (url.pathname === "/api/proxy")
        upstream = url.searchParams.get("url") || req.postDataJSON()?.url || "";
      const json = (body) => route.fulfill({ json: body });
      if (upstream.endsWith("/ispark/Park")) {
        return route.fulfill({
          headers: {
            "content-type": "application/json",
            "x-proxy-cache": "MISS",
          },
          body: JSON.stringify(
            [3401, 3404].map((parkID, index) => ({
              parkID,
              capacity: 100,
              emptyCapacity: 12,
              isOpen: 1 - index,
              workHours: "24 Saat",
            })),
          ),
        });
      }
      if (upstream.includes("/ispark/ParkDetay")) {
        const parkID = Number(new URL(upstream).searchParams.get("id"));
        return json([
          {
            parkID,
            capacity: 100,
            emptyCapacity: 12,
            workHours: "24 Saat",
            updateDate:
              parkID === 3401 ? "27.11.2026 11:55:00" : "27.11.2026 10:30:00",
          },
        ]);
      }
      if (upstream.startsWith("https://api.transitous.org/api/v1/plan?")) {
        const plan = new URL(upstream);
        const matchesFixture =
          plan.searchParams.get("fromPlace") === `${start.lat},${start.lon}` &&
          plan.searchParams.get("toPlace") === `${end.lat},${end.lon}`;
        const legs = [
          {
            mode: "WALK",
            from: { ...start, name: start.ad },
            to: { ...end, name: end.ad },
            startTime: "2026-11-27T09:00:00Z",
            endTime: "2026-11-27T09:25:00Z",
            distance: 1700,
          },
        ];
        return json({ itineraries: matchesFixture ? [{ legs }] : [] });
      }
      if (upstream.includes("GetLines"))
        return json({
          Success: true,
          Data: lines.map((Name, i) => ({ Id: i + 1, Name, Order: i })),
        });
      if (upstream.includes("GetStations"))
        return json({
          Success: true,
          Data: lines.flatMap((LineName, i) =>
            [start, end].map((p, j) => ({
              Id: i * 10 + j + 1,
              LineId: i + 1,
              LineName,
              Order: j + 1,
              Name: p.ad,
              DetailInfo: { Latitude: p.lat, Longitude: p.lon },
            })),
          ),
        });
      if (upstream.includes("GetDirectionById"))
        return json({
          Success: true,
          Data: [{ DirectionId: 1, DirectionName: "Fixture Destination" }],
        });
      if (upstream.includes("GetTimeTable"))
        return json({
          Success: true,
          Data: [
            {
              LastStation: "Fixture Destination",
              TimeInfos: { Times: ["12:10"] },
            },
          ],
        });
      if (url.pathname.endsWith("/iett-ag.json"))
        return json({
          hatlar: Array.from({ length: 101 }, () => ({ yon: {} })),
          duraklar: {},
        });
      if (url.pathname.endsWith("/vapur.json")) return json([]);
      if (url.pathname === "/api/proxy" || url.origin !== origin)
        return route.fulfill({ status: 503, body: "Fixture unavailable" });
      return route.continue();
    });
    await page.goto(origin);
    await page.clock.setFixedTime(new Date("2026-11-27T09:00:00Z"));
    await page.locator("[data-sekme=rota]").click();
    const check = page.locator("#route-accessibility-preference");
    await check.waitFor();
    assert.equal(await check.isChecked(), false);
    await page.locator("[data-kayitli=ev][data-kayitli-alan=nereye]").click();
    const card = page.locator("[data-rota]").first();
    await card.waitFor().catch(async (e) => {
      console.log(
        await page.locator("#icerik").innerText(),
        errors,
        await page.evaluate(() => window.searches),
      );
      throw e;
    });
    assert.equal(await page.locator(".route-accessibility-summary").count(), 0);
    await check.focus();
    await page.keyboard.press("Space");
    assert.equal(await check.isChecked(), true);
    if (lang === "en") await page.evaluate(() => (window.holdNext = true));
    await page.locator("[data-rotabul]").click();
    if (lang === "en") {
      await page.waitForFunction(() => window.releaseSearch);
      await check.focus();
      await page.keyboard.press("Space");
      await page.evaluate(() => window.releaseSearch());
    }
    await card.waitFor().catch(async (e) => {
      console.log(
        await page.locator("#icerik").innerText(),
        errors,
        await page.evaluate(() => window.searches),
      );
      throw e;
    });
    const verified =
      lang === "en"
        ? "Published access information available"
        : "Yayımlanmış erişim bilgisi var";
    const unknown =
      lang === "en" ? "Access information incomplete" : "Erişim bilgisi eksik";
    assert.match(await card.innerText(), /T1/);
    assert.ok((await card.innerText()).includes(verified));
    assert.ok((await page.locator("#icerik").innerText()).includes(unknown));
    assert.doesNotMatch(
      await page
        .locator("[data-rota]")
        .allTextContents()
        .then((x) => x.join(" ")),
      /T3/,
    );
    const prices = await page.locator("[data-rota]").allTextContents();
    await page.locator("[data-sirala-ac]").click();
    const cheapest = page.locator("[data-rfiltre=cheapest]");
    await cheapest.focus();
    await page.keyboard.press("Space");
    await page.waitForFunction(
      () =>
        document
          .querySelector("[data-rfiltre=cheapest]")
          .getAttribute("aria-pressed") === "true",
    );
    assert.deepEqual(
      (await page.locator("[data-rota]").allTextContents()).sort(),
      prices.sort(),
    );
    assert.match(await card.innerText(), /\b0\.00\s*₺/);
    assert.match(
      await page
        .locator("[data-rota]")
        .allTextContents()
        .then((items) => items.join(" ")),
      lang === "en" ? /Scheduled 12:10/ : /Tarife 12:10/,
    );
    assert.equal(await page.locator("[data-rota] .canli").count(), 0);
    // Kartın klavye hedefi içindeki gerçek düğmedir (Faz 9).
    await page.locator("[data-rota]").filter({ hasText: "T1" }).first().locator("button.kart-dugme").focus();
    await page.keyboard.press("Enter");
    const back = page.locator("[data-geri]:visible");
    await back.waitFor();
    assert.ok(
      (
        await page.locator(".route-accessibility-summary p").first().innerText()
      ).includes(verified),
    );
    assert.ok(
      (await page.locator(".route-accessibility-summary a").count()) >= 3,
    );
    await back.click();
    if (lang === "tr") await check.uncheck();
    await page.locator("[data-rotabul]").click();
    await card.waitFor().catch(async (e) => {
      console.log(
        await page.locator("#icerik").innerText(),
        errors,
        await page.evaluate(() => window.searches),
      );
      throw e;
    });
    assert.equal(await page.locator(".route-accessibility-summary").count(), 0);
    await card.focus();
    await page.keyboard.press("Space");
    await back.waitFor();
    assert.equal(await page.locator(".route-accessibility-summary").count(), 0);
    if (lang === "en") {
      const requests = await page.evaluate(() => window.searches);
      assert.deepEqual(requests.slice(-2), [{ accessible: true }, {}]);
    }
    await back.click();
    await page.locator("[data-route-park-ride-toggle]").focus();
    await page.keyboard.press("Enter");
    const openPark = page.locator('[data-pr-park-id="3401"]');
    const closedPark = page.locator('[data-pr-park-id="3404"]');
    await openPark.locator("[data-pr-facility-badge=open]").waitFor();
    assert.match(await openPark.innerText(), /Giyimkent.Tekstilkent/);
    assert.match(await closedPark.innerText(), /Yenimahalle/);
    assert.match(await openPark.innerText(), /M7/);
    assert.match(await closedPark.innerText(), /M7/);
    assert.equal(
      await openPark.locator("[data-pr-occupancy-badge=fresh]").count(),
      1,
    );
    assert.equal(
      await closedPark.locator("[data-pr-facility-badge=closed]").count(),
      1,
    );
    assert.equal(
      await closedPark.locator("[data-pr-occupancy-badge=stale]").count(),
      1,
    );
    assert.equal(
      await page.locator("[data-pr-walk-time=unverified]").count(),
      2,
    );
    assert.equal(
      await page.locator("[data-pr-step-free=unverified]").count(),
      2,
    );
    await page.locator("[data-pr-filter=available]").focus();
    await page.keyboard.press("Space");
    assert.equal(await closedPark.count(), 0);
    await page.locator('[data-pr-select-station="3401"]').focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() =>
      document.querySelector("#yer_nereden").value.includes("Giyimkent"),
    );

    assert.deepEqual(errors, []);
    console.log(
      `${lang} built planner passed accessibility, fares, schedule labels and Park & Ride with ${lang === "en" ? "a delayed worker response" : "local routing"}`,
    );
    await context.close();
  }
} finally {
  await browser.close();
  await new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
}
