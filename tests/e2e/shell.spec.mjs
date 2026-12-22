// Application shell: four tabs, the Hatlar sub-tabs, one h1 per screen, page title and the
// desktop navigation rail.
import { expect, test } from "@playwright/test";
import { metroHandlers, openApp, openLineTab, openTab, trackPageErrors } from "./helpers.mjs";

const visibleH1 = (page) => page.locator("h1").filter({ visible: true });

test("dört sekme, Hatlar alt sekmeleri ve her ekranda tek h1", async ({ page }) => {
  const errors = trackPageErrors(page);
  await openApp(page, { handlers: metroHandlers() });

  const tabs = page.locator("#sekmeler button[data-sekme]");
  await expect(tabs).toHaveText([/Ana/, /Duraklar/, /Hatlar/, /Kesinti/]);
  await expect(page.locator('#sekmeler button[data-sekme="yakin"]')).toHaveAttribute("aria-current", "page");
  await expect(visibleH1(page)).toHaveCount(1);

  const titles = new Set([await visibleH1(page).innerText()]);
  for (const name of ["duraklar", "hatlar", "kesinti"]) {
    await openTab(page, name);
    await expect(page.locator(`#sekmeler button[data-sekme="${name}"]`)).toHaveAttribute("aria-current", "page");
    await expect(visibleH1(page)).toHaveCount(1);
    // Sekme verisi (ör. Hatlar listesi) gelene kadar h1 bir an önceki ekranın adında kalabilir:
    // yavaş CI'da hemen okunan metin bir öncekiyle aynı çıkıyordu. Yeni ad beklenir.
    await expect.poll(async () => titles.has(await visibleH1(page).innerText()), { timeout: 5000 }).toBe(false);
    titles.add(await visibleH1(page).innerText());
  }
  // Every screen names itself in the h1.
  expect(titles.size).toBe(4);

  const subTabs = page.locator("#altSekmeler button[data-sekme]");
  await openTab(page, "hatlar");
  await expect(subTabs).toHaveText([/Otobüs/, /Raylı/, /Vapur/]);
  const headings = [];
  for (const name of ["otobus", "rayli", "vapur"]) {
    await openLineTab(page, name);
    await expect(page.locator(`#altSekmeler button[data-sekme="${name}"]`)).toHaveAttribute("aria-current", "page");
    // The top-level tab stays on Hatlar while a sub-tab is open.
    await expect(page.locator('#sekmeler button[data-sekme="hatlar"]')).toHaveAttribute("aria-current", "page");
    await expect(visibleH1(page)).toHaveCount(1);
    // Üst sekmelerdeki gibi: liste gelene kadar h1 bir an önceki alt sekmenin adında kalabilir.
    await expect.poll(async () => headings.includes(await visibleH1(page).innerText()), { timeout: 5000 }).toBe(false);
    headings.push(await visibleH1(page).innerText());
  }
  expect(new Set(headings).size).toBe(3);
  expect(errors).toEqual([]);
});

test("statik veriyle Otobüs, Raylı ve Vapur listeleri dolar", async ({ page }) => {
  await openApp(page, { handlers: metroHandlers() });
  await openLineTab(page, "otobus");
  await page.locator("#icerik input[type=search], #icerik input[type=text]").first().fill("500T");
  await expect(page.locator("#icerik [data-hat]").filter({ hasText: "500T" }).first()).toBeVisible();
  await openLineTab(page, "rayli");
  await expect(page.locator("#icerik").getByText("M4", { exact: false }).first()).toBeVisible();
  await openLineTab(page, "vapur");
  await expect(page.locator("#icerik").getByText(/Kadıköy/).first()).toBeVisible();
});

test("masaüstünde sekmeler sol menüde, içerik haritanın yanında durur", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page);
  const nav = await page.locator("#sekmeler").boundingBox();
  const panel = await page.locator("#panel").boundingBox();
  // Vertical rail on the left edge, taller than wide; the panel starts to its right.
  expect(nav.x).toBeLessThan(8);
  expect(nav.height).toBeGreaterThan(nav.width * 2);
  expect(panel.x).toBeGreaterThanOrEqual(nav.x + nav.width - 1);
  const buttons = await page.locator("#sekmeler button[data-sekme]").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
  expect([...buttons].sort((a, b) => a - b)).toEqual(buttons);
  expect(new Set(buttons).size).toBe(4);
});

test("Ayarlar penceresi sürümü gösterir ve dil değişir", async ({ page }) => {
  await openApp(page);
  await page.locator("#katmanBtn").click();
  const modal = page.locator("#altModal");
  await expect(modal.getByText("Sürüm 2.0", { exact: true })).toBeVisible();
  await modal.locator('#langSegment [data-lang="en"]').click();
  await expect(modal.getByText("Version 2.0", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
  await expect(page.locator('#sekmeler button[data-sekme="yakin"]')).toContainText("Home");
});
