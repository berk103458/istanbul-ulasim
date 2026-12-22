// İETT canlı konumu kesildiğinde: son gerçek konumdan tahmin (gri aralık, "tahmini"), asla "canlı" değil.
// Konum, tarife ve duyuru mock'tur; saat sabittir (helpers.FIXED_TIME = 12:00:05 İstanbul).
import { expect, test } from "@playwright/test";
import { openApp, soapJson, trackPageErrors } from "./helpers.mjs";

test.use({ viewport: { width: 1280, height: 800 } });

const BUS = { kapino: "C-1907", enlem: "41.03626", boylam: "29.16945", guzergahkodu: "9ÇN_G_D0", yon: "YEŞİLTEPE", son_konum_zamani: "2026-11-27 12:00:00", hiz: "24" };

test("canlı veri kesilince otobüs son konumundan tahminle sürer; satır gri aralık ve 'tahmini' gösterir", async ({ page }) => {
  const errors = trackPageErrors(page);
  let feedDown = false;
  const konumIstekleri = [];
  const handlers = [
    ({ soapMethod }) => {
      if (soapMethod !== "GetHatOtoKonum_json") return undefined;
      konumIstekleri.push(feedDown ? 503 : 200);
      return feedDown
        ? { status: 503, contentType: "text/plain", body: "down" }
        : soapJson("GetHatOtoKonum_json", [BUS]);
    },
    ({ soapMethod }) => (soapMethod === "GetDuyurular_json" ? soapJson("GetDuyurular_json", []) : undefined),
  ];
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude: 41.0163, longitude: 29.22581 });
  await openApp(page, {
    handlers,
    storage: { favorites: { favoriler: ["9ÇN"], favoriDuraklar: [], favoriteFolders: [] } },
  });

  await page.locator('[data-ana-secim="sik"]').click();
  const row = page.locator('[data-odakla="9ÇN/C-1907"]').first();
  await expect(row).toBeVisible({ timeout: 20_000 });
  await expect(row.locator(".nearby-st.is-live")).toHaveCount(1);
  const marker = page.locator("#harita .arac").first();
  const ilkKonum = await marker.boundingBox();

  feedDown = true;
  await page.clock.runFor(6 * 60_000);
  await expect.poll(() => konumIstekleri.includes(503)).toBe(true);

  await expect(row.locator(".nearby-st.is-sim")).toHaveCount(1, { timeout: 20_000 });
  await expect(row.locator(".nearby-st.is-live")).toHaveCount(0);
  await expect(row.locator(".sure.tahmin")).toHaveText(/~\s*\d+–\d+\s*dk/);
  await expect(page.locator("#harita .arac.tahmini").first()).toBeAttached();
  const yeniKonum = await page.locator("#harita .arac").first().boundingBox();
  expect(Math.hypot(yeniKonum.x - ilkKonum.x, yeniKonum.y - ilkKonum.y)).toBeGreaterThan(2);
  if (process.env.SIM_SHOT) await page.screenshot({ path: process.env.SIM_SHOT });
  expect(errors).toEqual([]);
});
