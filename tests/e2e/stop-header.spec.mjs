// Ekran geri bildirimi Madde 7: durak detayı başlığı uzun ad, uzun yön ve "Yaklaşınca bildir"
// açıkken de çakışmaz; bildirim kutusu başlığı örtmez; bildirim düğmesi paneli yeniden çizmez.
import { expect, test } from "@playwright/test";
import { openApp, openTab, soapJson, settle } from "./helpers.mjs";

const liveBus = ({ soapMethod, body }) => {
  if (soapMethod !== "GetHatOtoKonum_json") return undefined;
  const line = /<HatKodu>([^<]*)<\/HatKodu>/.exec(body)?.[1];
  return soapJson("GetHatOtoKonum_json", line === "9ÇN" ? [{
    kapino: "C-1907", enlem: "41.03626", boylam: "29.16945", guzergahkodu: "9ÇN_G_D0",
    yon: "YEŞİLTEPE", son_konum_zamani: "2026-11-27 12:00:00", yakinDurakKodu: "218461",
  }] : []);
};

const rect = (page, selector) => page.locator(selector).first().evaluate((el) => {
  const b = el.getBoundingClientRect();
  return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
});
const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

async function openStop(page) {
  const group = page.locator("details.durak-grup").first();
  if ((await group.getAttribute("open")) === null) await group.locator("summary").click();
  await group.locator("[data-yakin-durak]").filter({ hasText: "Siteler yönü" }).first().click();
  await expect(page.locator('#altModal [data-modal-hat-chip="9ÇN"]')).toBeVisible();
}

for (const [width, height] of [[360, 640], [390, 844]]) for (const gorunum of ["iskele", "harita", "peron"]) {
  test(`durak başlığı ${width}x${height} ${gorunum}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openApp(page, { handlers: [liveBus], gorunum, mode: gorunum === "peron" ? "dark" : "light" });
    await openTab(page, "duraklar");
    await openStop(page);
    await page.evaluate(() => {
      document.querySelector("#modalBaslik").textContent = "Mimarsinan Kiptaş Konutları - Şehit Cihan Geçit Ortaokulu Karşısı";
      document.querySelector("#modalDurakYon > span:last-child").textContent = "Avcılar Merkez Üniversite Kampüsü Metrobüs Peronları yönü";
    });
    const [h2, dir, fav, close] = await Promise.all(["#modalBaslik", "#modalDurakYon", "#favDurakBtn", "#altModal [data-modal-kapat]"].map((s) => rect(page, s)));
    for (const button of [fav, close]) {
      expect(overlaps(h2, button)).toBe(false);
      expect(overlaps(dir, button)).toBe(false);
      expect(button.right).toBeLessThanOrEqual(width);
      expect(button.bottom - button.top).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    // "Yaklaşınca bildir": yalnız düğme güncellenir (panel yeniden çizilmez, odak kalır).
    await page.locator('#altModal [data-modal-hat-chip="9ÇN"]').click();
    await settle(page);
    const notify = page.locator("[data-bildir-hat]").first();
    await expect(notify).toHaveAttribute("aria-pressed", "false");
    const marker = await notify.evaluate((el) => { el.dataset.testMarker = "1"; return true; });
    expect(marker).toBe(true);
    await notify.click();
    await expect(notify).toHaveAttribute("aria-pressed", "true");
    await expect(notify).toHaveAttribute("data-test-marker", "1");
    const toast = page.locator("#toastKutu .toast-oge");
    await expect(toast).toBeVisible();
    expect(await toast.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)");
    await notify.click();
    await expect(notify).toHaveAttribute("aria-pressed", "false");

    // Durak detayı açıkken yeni bildirim başlığı örtmez.
    await page.locator("[data-geri]").first().click();
    await settle(page);
    await openStop(page);
    await page.evaluate(() => {
      document.querySelector("#toastKutu").innerHTML = '<div class="toast-oge"><strong>Alarm</strong><span>9ÇN</span></div>';
    });
    const head = await rect(page, "#altModal .modal-baslik");
    expect(overlaps(await rect(page, "#toastKutu .toast-oge"), head)).toBe(false);
  });
}
