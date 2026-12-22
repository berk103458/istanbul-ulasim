// Saved places on the device (there is no account or sign-in any more).
import { expect, test } from "@playwright/test";
import { json, openApp, openRoute, openTab, settle, trackPageErrors } from "./helpers.mjs";

const placeName = "Okul";
const address = "Merkez Mahallesi Yunus Emre Caddesi 9/1";

const geocode = ({ upstream }) => {
  if (!upstream.startsWith("https://api.transitous.org/api/v1/geocode?")) return undefined;
  return json([{
    type: "ADDRESS", id: "fixture-street", name: "Yunus Emre Caddesi", street: "Yunus Emre Caddesi",
    lat: 41.0345, lon: 29.176, score: 1,
    areas: [
      { name: "Merkez", adminLevel: 8 },
      { name: "Çekmeköy", adminLevel: 6 },
      { name: "İstanbul", adminLevel: 4 },
    ],
  }]);
};

test("misafir: adres arama, pin sürükleme, kayıt ve tek dokunuşla rota", async ({ page }) => {
  const errors = trackPageErrors(page);
  await openApp(page, { handlers: [geocode] });
  const modal = page.locator("#altModal");
  const heading = (name) => modal.getByRole("heading", { name, exact: true });
  const control = (name) => modal.getByRole("button", { name, exact: true });
  const close = () => modal.locator("[data-modal-kapat]").click();

  // Search-row button (visible while searching): a 48px target that opens saved places (no sign-in).
  await page.locator("#homeSearchInput").click();
  const profile = page.locator("#homeProfile");
  await expect(profile).toHaveAttribute("aria-label", "Kayıtlı yerler");
  const target = await profile.boundingBox();
  expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(45);
  await profile.click();
  await expect(heading("Kayıtlı yerler")).toBeVisible();
  await expect(modal.getByRole("button", { name: /Giriş|Kayıt ol/ })).toHaveCount(0);
  await close();
  await page.locator("#aramaKapat").click();

  // Rota → manage places → add a place from a street result (no house number in the data).
  await openRoute(page);
  await page.locator("[data-yeri-yonet]").click();
  await expect(heading("Kayıtlı yerler")).toBeVisible();
  await control("Yer ekle").click();
  await modal.getByLabel("Yer adı").fill(placeName);
  await modal.getByLabel("Adres", { exact: true }).fill(address);
  await control("Adres ara").click();
  await modal.getByRole("button", { name: /Yunus Emre Caddesi.*Çekmeköy/i }).first().click();
  await expect(modal.getByText(/Kapı numarası bulunamadı/)).toBeVisible();

  // The pin can be dragged; the coordinate field follows it.
  const pin = modal.locator(".places-map .maplibregl-marker");
  await pin.waitFor();
  await pin.scrollIntoViewIfNeeded();
  const latInput = modal.getByLabel("Enlem");
  const latBefore = Number(await latInput.inputValue());
  const box = await pin.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 32, box.y + box.height / 2 + 35, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => Number(await latInput.inputValue())).not.toBe(latBefore);
  const markerLat = Number(await latInput.inputValue());

  await control("Yeri kaydet").click();
  await expect(heading("Kayıtlı yerler")).toBeVisible();
  await expect(modal.getByText(placeName, { exact: true })).toBeVisible();
  await close();

  // Stored on the device with the dragged coordinate and the chosen street result.
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("ulasim.savedPlaces")).d);
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ type: "ozel", name: placeName, address: "Yunus Emre Caddesi, Merkez, Çekmeköy, İstanbul" });
  expect(Math.abs(stored[0].lat - markerLat)).toBeLessThan(1e-5);

  // Home: Ev and İş are buttons; the custom place is offered as soon as the search opens. One tap
  // opens the route with the destination filled.
  await openTab(page, "yakin");
  await expect(page.locator('#evIs [data-kayitli="ev"]')).toBeVisible();
  await expect(page.locator('#evIs [data-kayitli="is"]')).toBeVisible();
  const saved = page.locator("#homeSearchResults [data-home-result]").filter({ hasText: placeName });
  await page.locator("#homeSearchInput").click();
  await saved.click();
  // Both ends set: the form folds into one "Konumum → place" line.
  await expect(page.locator(".rota-ozet-varis")).toHaveText(placeName);

  // Rota: the saved place is offered for both ends, once, for the field being edited.
  const from = page.locator('[data-kayitli-alan="nereden"]').filter({ hasText: placeName });
  const to = page.locator('[data-kayitli-alan="nereye"]').filter({ hasText: placeName });
  await page.locator("[data-rota-duzenle]").click();
  await page.locator("#yer_nereden").click();
  await expect(to).toHaveCount(0);
  await from.click();
  await expect(page.locator(".rota-ozet .rota-ozet-uc").first()).toHaveText(placeName);
  await page.locator("[data-rota-duzenle]").click();
  await page.locator("#yer_nereye").click();
  await to.click();
  await expect(page.locator(".rota-ozet-varis")).toHaveText(placeName);

  // The place survives a reload.
  await page.reload();
  await settle(page);
  await page.locator("#homeSearchInput").click();
  await expect(saved).toBeVisible();
  await page.locator("#aramaKapat").click();
  await openRoute(page);
  await expect(page.locator('[data-kayitli-alan="nereye"]').filter({ hasText: placeName })).toBeVisible();
  expect(errors).toEqual([]);
});
