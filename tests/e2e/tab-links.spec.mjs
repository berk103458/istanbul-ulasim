// Eski ?tab= bağlantıları (manifest kısayolları, paylaşılan adresler) yeni dört sekmede de açılır.
import { expect, test } from "@playwright/test";
import { openApp, trackPageErrors } from "./helpers.mjs";

const CASES = [
  ["yakin", "yakin", "yakin"],
  ["duraklar", "duraklar", "duraklar"],
  ["rota", "yakin", "rota"],
  ["otobus", "hatlar", "otobus"],
  ["rayli", "hatlar", "rayli"],
  ["vapur", "hatlar", "vapur"],
  ["kesinti", "kesinti", "kesinti"],
];

for (const [tab, nav, page_] of CASES) {
  test(`?tab=${tab}`, async ({ page }) => {
    const errors = trackPageErrors(page);
    await openApp(page, { path: `/?tab=${tab}` });
    await expect(page.locator("body")).toHaveAttribute("data-page", page_);
    await expect(page.locator(`#sekmeler button[data-sekme="${nav}"]`)).toHaveAttribute("aria-current", "page");
    if (tab === "rota") {
      await expect(page.locator("#yer_nereye")).toBeVisible();
      await page.locator("#icerik [data-geri]").click();
      await expect(page.locator("body")).toHaveAttribute("data-page", "yakin");
    }
    expect(errors).toEqual([]);
  });
}
