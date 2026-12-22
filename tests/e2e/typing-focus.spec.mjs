// Yazarken alt gezinme gizlenir ve alt sayfa tam açılır; odak çıkınca eski hâline döner.
import { expect, test } from "@playwright/test";
import { metroHandlers, openApp, openLineTab, trackPageErrors } from "./helpers.mjs";

const nav = (page) => page.locator("#sekmeler");
const sheet = (page) => page.evaluate(() => document.body.dataset.sheet);

test.use({ hasTouch: true });

test("çevrimdışı şema: kutuya dokununca klavyeye yer açılır, dokunulan öneri seçilir", async ({ page }) => {
  const errors = trackPageErrors(page);
  await openApp(page, { handlers: metroHandlers() });
  await openLineTab(page, "rayli");
  await page.locator("[data-ray-sema]").tap();
  const station = page.locator("[data-rail-station]");
  await expect(station).toBeVisible();
  const once = await sheet(page);
  expect(once).toBe("yarim");

  await station.tap();
  await expect(nav(page)).toBeHidden();
  expect(await sheet(page)).toBe("tam");
  await station.fill("taksim");
  const option = page.locator("[data-rail-station-list] [role=option]").first();
  // Klavye açıkken görünür alan yaklaşık yarıya iner: öneri üst yarıda kalmalı.
  const box = await option.boundingBox();
  expect(box.y + box.height).toBeLessThan(844 / 2);
  await option.tap();
  await expect(station).toHaveAttribute("data-value", "node:taksim");
  await expect(nav(page)).toBeVisible();
  expect(await sheet(page)).toBe(once);

  // Kutudan kutuya geçerken gezinme geri gelmez; dışarı dokununca gelir.
  await page.locator("[data-rail-line]").tap();
  await station.focus(); // açık hat listesi istasyon kutusunu örter: klavyedeki "ileri" gibi geçilir
  await page.waitForTimeout(250);
  await expect(nav(page)).toBeHidden();
  await page.locator(".offline-rail-screen h2").tap();
  await expect(nav(page)).toBeVisible();

  // Klavyedeki "Git" (Enter) öneriyi seçer ve yazmayı bitirir.
  await station.tap();
  await station.fill("levent");
  await station.press("Enter");
  await expect(station).not.toHaveAttribute("data-value", "node:taksim");
  await expect(nav(page)).toBeVisible();

  // Odak kutudayken geri gidilirse gezinme gizli kalmaz.
  await station.tap();
  await expect(nav(page)).toBeHidden();
  await page.goBack();
  await expect(page.locator(".offline-rail-screen")).toHaveCount(0);
  await expect(nav(page)).toBeVisible();
  expect(errors).toEqual([]);
});

test("otobüs araması: yazarken gezinme gizli kalır, sonuca dokununca hat açılır ve gezinme döner", async ({ page }) => {
  const errors = trackPageErrors(page);
  await openApp(page);
  await openLineTab(page, "otobus");
  const once = await sheet(page);
  const search = page.locator("#ara");
  await search.tap();
  await expect(nav(page)).toBeHidden();
  await search.pressSequentially("500T", { delay: 60 });
  const line = page.locator('#icerik [data-hat="500T"]').first();
  await expect(line).toBeVisible();
  await page.waitForTimeout(400);
  await expect(nav(page)).toBeHidden();
  await line.tap();
  await expect(page.locator("body")).toHaveAttribute("data-page", "hat");
  await expect(nav(page)).toBeVisible();
  expect(await sheet(page)).toBe(once);
  expect(errors).toEqual([]);
});

test("Android geri tuşu: klavye kapanınca odak kutuda kalsa da gezinme döner", async ({ page }) => {
  await openApp(page);
  await openLineTab(page, "otobus");
  const once = await sheet(page);
  const { width, height } = page.viewportSize();
  const search = page.locator("#ara");
  await search.tap();
  // Klavye açılırken gerçek cihazda ölçülen sıra: önce iki kat küçülme, hemen ardından asıl boy.
  await page.setViewportSize({ width, height: height - 600 });
  await page.setViewportSize({ width, height: height - 336 });
  await page.waitForTimeout(500);
  await expect(nav(page)).toBeHidden();
  await expect(search).toBeFocused();
  // Klavyenin öneri satırı gibi küçük değişiklikler yazmayı bitirmez.
  await page.setViewportSize({ width, height: height - 290 });
  await page.waitForTimeout(500);
  await expect(nav(page)).toBeHidden();

  await page.setViewportSize({ width, height }); // geri tuşu: odak olayı gelmez
  await expect(nav(page)).toBeVisible();
  expect(await sheet(page)).toBe(once);

  // Kutuya yeniden dokununca yazma yeniden başlar.
  await search.tap();
  await expect(nav(page)).toBeHidden();
});
