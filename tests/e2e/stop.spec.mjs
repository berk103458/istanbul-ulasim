// Duraklar → grouped stop row → stop detail dialog, with a mocked live İETT vehicle.
import { expect, test } from "@playwright/test";
import { openApp, openTab, soapJson, trackPageErrors } from "./helpers.mjs";

// One 9ÇN bus three stops before Köyiçi (214431) on the "G" direction; coordinates are the
// ÖZLEM SOKAK stop of the bundled public/data/iett-ag.json.
const liveBus = ({ soapMethod, body }) => {
  if (soapMethod !== "GetHatOtoKonum_json") return undefined;
  const line = /<HatKodu>([^<]*)<\/HatKodu>/.exec(body)?.[1];
  return soapJson("GetHatOtoKonum_json", line === "9ÇN" ? [{
    kapino: "C-1907", enlem: "41.03626", boylam: "29.16945", guzergahkodu: "9ÇN_G_D0",
    yon: "YEŞİLTEPE", son_konum_zamani: "2026-11-27 12:00:00", yakinDurakKodu: "218461",
  }] : []);
};

test("gruplanmış yakın durak satırından durak detayı açılır", async ({ page }) => {
  const errors = trackPageErrors(page);
  await openApp(page, { handlers: [liveBus] });
  await openTab(page, "duraklar");

  // The device stands on the Köyiçi stop: heading and grouped row come from the static network.
  await expect(page.locator(".current-stop-title")).toContainText("Köyiçi");
  const group = page.locator("details.durak-grup").first();
  // Başlık durak adı + "10 m · 1 dk yürüme" mesafe satırını taşır.
  await expect(group.locator("summary .bas")).toHaveText(/^Köyiçi/);
  // Dakikalar satırda, kaynağı etiketli; durak ve hat listesi yalnız dakika yokken yazılır.
  await expect(group.locator("summary .nearby-stop-eta")).toContainText(/\d+ dk[\s\S]*tarifeye göre/);
  await expect(group).not.toHaveAttribute("open", "");

  // The summary is a native disclosure: keyboard opens it and reveals one row per direction.
  await group.locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(group).toHaveAttribute("open", "");
  const member = group.locator("[data-yakin-durak]").filter({ hasText: "Siteler yönü" }).first();
  await expect(member).toBeVisible();
  await member.click();

  const modal = page.locator("#altModal");
  const dialog = modal.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { level: 2, name: "Köyiçi" })).toBeVisible();
  await expect(modal.locator("#modalDurakYon")).toContainText("Siteler yönü");
  await expect(modal.getByText(/Durak 214431/)).toBeVisible();
  // Lines passing the stop (static catalogue) and the mocked live vehicle.
  await expect(modal.locator('[data-modal-hat-chip="9ÇN"]')).toBeVisible();
  await expect(modal.locator("#modalGovde")).toContainText("9ÇN");
  // Güvenilir canlı satır sade: kapı no yazılmaz, satır o aracın sayfasını açar.
  await expect(modal.locator('#modalGovde [data-modal-arac="C-1907"]')).toBeVisible();
  await expect(modal.locator('[data-modal-arac="C-1907"] .sure')).toHaveText(/^\d+ dk$/);
  await expect(modal.locator("#modalGovde .stop-schedule-fallback")).toHaveCount(0);

  // Escape closes the dialog and returns focus to the row that opened it.
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
  await expect(member).toBeFocused();
  expect(errors).toEqual([]);
});
