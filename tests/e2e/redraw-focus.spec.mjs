// Aynı sayfa yeniden çiziminde (canlı yenileme, filo düğmesi) odak ve kaydırma konumu korunur.
import { expect, test } from "@playwright/test";
import { openApp, openTab } from "./helpers.mjs";

test("Duraklar yeniden çizilince odak ve kaydırma yerinde kalır", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page);
  await openTab(page, "duraklar");
  const panel = page.locator("#icerik");
  const group = page.locator("details.durak-grup").first();
  await group.locator("summary").click();
  const inner = group.locator("button[data-yakin-durak]").first();
  await inner.focus();
  const key = await inner.getAttribute("data-yakin-durak");
  await panel.evaluate((el) => { el.scrollTop = 80; });
  const before = await panel.evaluate((el) => el.scrollTop);
  await page.locator("[data-filo-toggle]").first().evaluate((el) => el.click());
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest("[data-yakin-durak]")?.getAttribute("data-yakin-durak"))).toBe(key);
  expect(await panel.evaluate((el) => el.scrollTop)).toBe(before);
});
