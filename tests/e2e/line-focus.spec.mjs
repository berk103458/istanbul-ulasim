// Hat odağı duman testi: haritadaki otobüse basınca yalnız o hattın o yönü kalır; sürükleme
// odağı kapatmaz; Escape ve boş harita dokunuşu önceki görünüme döndürür. İETT konumları mock'tur.
import { expect, test } from "@playwright/test";
import { openApp, openTab, soapJson, trackPageErrors } from "./helpers.mjs";

test.use({ viewport: { width: 1280, height: 800 } });

// Koordinatlar public/data/iett-ag.json duraklarıdır (9ÇN gidiş/dönüş, 11C gidiş).
const BUSES = {
  "9ÇN": [
    { kapino: "C-1907", enlem: "41.03626", boylam: "29.16945", guzergahkodu: "9ÇN_G_D0", yon: "YEŞİLTEPE", son_konum_zamani: "2026-11-27 12:00:00" },
    { kapino: "C-1908", enlem: "41.0163", boylam: "29.22581", guzergahkodu: "9ÇN_G_D0", yon: "YEŞİLTEPE", son_konum_zamani: "2026-11-27 12:00:00" },
    { kapino: "C-2001", enlem: "41.02097", boylam: "29.23274", guzergahkodu: "9ÇN_D_D0", yon: "ÇEKMEKÖY", son_konum_zamani: "2026-11-27 12:00:00" },
  ],
  "11C": [
    { kapino: "K-0011", enlem: "41.02746", boylam: "29.04911", guzergahkodu: "11C_G_D0", yon: "ÜSKÜDAR", son_konum_zamani: "2026-11-27 12:00:00" },
  ],
};
const liveBuses = ({ soapMethod, body }) => {
  if (soapMethod !== "GetHatOtoKonum_json") return undefined;
  const line = /<HatKodu>([^<]*)<\/HatKodu>/.exec(body)?.[1];
  return soapJson("GetHatOtoKonum_json", BUSES[line] || []);
};

test("otobüse basınca hat odağı açılır; sürükleme kapatmaz, Escape ve boş dokunuş kapatır", async ({ page }) => {
  const errors = trackPageErrors(page);
  await openApp(page, {
    handlers: [liveBuses],
    storage: { favorites: { favoriler: ["9ÇN", "11C"], favoriDuraklar: [], favoriteFolders: [] } },
  });

  const markers = page.locator("#harita .transit-marker.arac, #harita .transit-marker:has(.arac)");
  const strip = page.locator("#hatOdakSerit");
  await expect(markers).toHaveCount(4);
  await expect(strip).toBeHidden();

  // Sık Hatlarım listesindeki araç (data-odakla) haritadaki işaretle aynı odak yolunu kullanır.
  await page.locator('[data-ana-secim="sik"]').click();
  await page.locator('[data-odakla="9ÇN/C-1907"]').first().click();
  await expect(strip).toBeVisible();
  await expect(strip).toContainText("9ÇN · Gidiş");
  await expect(page.locator('[data-ak="takip"]')).toHaveAttribute("aria-pressed", "true");
  await expect(markers).toHaveCount(2); // yalnız 9ÇN gidiş: C-1907 + C-1908

  // Sürükleme: kamera takibi biter, odak ve izolasyon kalır.
  const box = await page.locator("#harita").boundingBox();
  const x = box.x + box.width - 220;
  const y = box.y + box.height - 160;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 90, y - 60, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[data-ak="takip"]')).toHaveAttribute("aria-pressed", "false");
  await expect(strip).toBeVisible();
  await expect(markers).toHaveCount(2);

  // Escape: önceki panel (Yakınımda) ve favori hatların tüm araçları geri gelir.
  await page.keyboard.press("Escape");
  await expect(strip).toBeHidden();
  await expect(page.locator('[data-ak="takip"]')).toHaveCount(0);
  await expect(markers).toHaveCount(4);

  // Yeniden gir; şeritteki kapat düğmesi klavyeyle çalışır.
  await page.locator('[data-odakla="9ÇN/C-1907"]').first().click();
  await expect(strip).toBeVisible();
  const close = strip.getByRole("button", { name: "9ÇN hat odağını kapat" });
  await close.focus();
  await page.keyboard.press("Enter");
  await expect(strip).toBeHidden();
  await expect(markers).toHaveCount(4);
  await expect(page.locator("#sayfaBaslik")).toBeFocused();

  await openTab(page, "duraklar");
  // Durak panosundaki araç satırı (aracOdakla) da aynı odağı açar; pano kapandıktan sonra Escape çalışır.
  await page.locator("details.durak-grup").first().locator("summary").click();
  await page.locator("details.durak-grup").first().locator("[data-yakin-durak]").filter({ hasText: "Siteler yönü" }).first().click();
  const modal = page.locator("#altModal");
  await expect(modal.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape"); // pano açıkken Escape panonundur
  await expect(modal).toBeHidden();
  await page.locator("details.durak-grup").first().locator("[data-yakin-durak]").filter({ hasText: "Siteler yönü" }).first().click();
  await modal.locator('[data-modal-arac="C-1907"]').first().click();
  await expect(modal).toBeHidden();
  await expect(strip).toBeVisible();
  await expect(strip).toContainText("9ÇN · Gidiş");
  await page.keyboard.press("Escape");
  await expect(strip).toBeHidden();
  await expect(markers).toHaveCount(4);

  // Haritadaki araç işaretinden gir; haritada boş bir yere dokunmak odaktan çıkarır.
  // Kamera kullanıcının çevresine oturur (odakaSigdir): işaret panelin altındaysa harita sürüklenip
  // işaret görünür alana getirilir, sonra işarete basılır.
  const panel = await page.locator("#panel").boundingBox();
  const hedef = markers.filter({ hasText: "9ÇN" }).first();
  const mb = await hedef.boundingBox();
  const dx = panel.x + panel.width + 260 - mb.x;
  const dy = box.y + box.height / 2 - mb.y;
  if (dx > 0) {
    const sx = box.x + box.width - 120;
    const sy = box.y + 120;
    await page.mouse.move(sx, sy);
    await page.mouse.down();
    await page.mouse.move(sx + Math.min(dx, 100), sy + dy * 0.1, { steps: 4 });
    await page.mouse.move(sx + dx, sy + dy, { steps: 8 });
    await page.mouse.up();
  }
  const gorunen = hedef;
  await gorunen.click();
  await expect(strip).toBeVisible();
  // Panelin sağında, güzergâhın ve harita düğmelerinin dışında bir nokta.
  await page.mouse.click(box.x + 640, box.y + 640);
  await expect(strip).toBeHidden();
  await expect(markers).toHaveCount(4);
  expect(errors).toEqual([]);
});
