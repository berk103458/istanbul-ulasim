import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import appPackage from "../../package.json" with { type: "json" };

const origin = process.env.PLACES_TEST_ORIGIN || "http://127.0.0.1:8799";
const screenshots = process.env.PLACES_SCREENSHOTS;
const appVersion = appPackage.version.replace(/^(\d+\.\d+)\.0$/, "$1");
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright-core");
const modes = screenshots ? [["a", "light"], ["a", "dark"], ["b", "light"], ["b", "dark"]] : [["a", "light"]];
const browser = await chromium.launch({ channel: "chrome", args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"], timeout: 15_000 });

async function request(path, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers["Content-Type"] = "application/json";
  return fetch(`${origin}/api${path}`, { method, headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
}

async function verify(theme, mode) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1,
    colorScheme: mode, locale: "tr-TR", timezoneId: "Europe/Istanbul", acceptDownloads: true,
    geolocation: { latitude: 41.03412, longitude: 29.17487, accuracy: 8 }, permissions: ["geolocation"] });
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const placeName = "Okul";
  const address = "Merkez Mahallesi Yunus Emre Caddesi 9/1";
  const body = { email: process.env.PLACES_TEST_EMAIL || `faz11-${randomUUID().slice(0, 8)}@example.test`, password: randomUUID() };
  let registered = false;
  let cleanupToken;
  const modal = page.locator("#altModal");
  const heading = (name) => modal.getByRole("heading", { name, exact: true });
  const control = (name) => modal.getByRole("button", { name, exact: true });
  const close = () => modal.locator("[data-modal-kapat]").click();
  const screenshot = (name) => screenshots && page.screenshot({ path: join(screenshots, `faz11-${theme}-${mode}-${name}.png`), animations: "disabled" });
  const check = (label) => console.log(`  ✓ ${label}`);
  const currentStop = () => page.locator(".current-stop-heading").filter({ hasText: /Şu an.*durağındasın/ }).waitFor();

  async function login() {
    await heading("Giriş yap").waitFor();
    await modal.getByLabel("E-posta").fill(body.email);
    await modal.getByLabel("Şifre").fill(body.password);
    const response = page.waitForResponse((r) => r.url().endsWith("/api/auth/login") && r.request().method() === "POST");
    await control("Giriş yap").click();
    const result = await response;
    assert.equal(result.status(), 200);
    cleanupToken = (await result.json()).token;
  }

  async function addWork(workAddress, returnHeading = "Kayıtlı yerler") {
    await modal.getByRole("button", { name: /İş.*Adres ekle/ }).click();
    await modal.getByLabel("Adres", { exact: true }).fill(workAddress);
    await control("Haritadan seç").click();
    await modal.locator(".places-map .maplibregl-marker").waitFor();
    await control("Yeri kaydet").click();
    await heading(returnHeading).waitFor();
    await modal.getByText(workAddress, { exact: true }).waitFor();
  }

  try {
    await page.addInitScript(({ theme, mode }) => {
      for (const [key, d] of Object.entries({ appearance: { theme, onboarded: true }, theme: mode })) {
        if (!localStorage.getItem(`ulasim.${key}`)) localStorage.setItem(`ulasim.${key}`, JSON.stringify({ t: Date.now(), d }));
      }
      localStorage.setItem("ulasim.lang", "tr");
    }, { theme, mode });
    await page.goto(origin, { waitUntil: "domcontentloaded", timeout: 20_000 });
    await page.locator(`html[data-theme=${theme}][data-color-mode=${mode}]`).waitFor({ state: "attached" });
    const profile = page.locator("#homeProfile");
    await profile.locator("svg").waitFor();
    const target = await profile.boundingBox();
    assert.ok(target.width >= 44 && target.height >= 44);
    assert.equal(await profile.getAttribute("aria-label"), "Giriş / Kayıt");
    await currentStop();
    await screenshot("misafir-ana-ekran");
    await profile.click();
    await heading("Giriş yap").waitFor();
    await screenshot("misafir-giris");
    await close();
    await page.locator('[data-sekme="rota"]').click();
    await page.locator("[data-yeri-yonet]").click();
    await heading("Kayıtlı yerler").waitFor();
    await control("Yer ekle").click();
    await modal.getByLabel("Yer adı").fill(placeName);
    await modal.getByLabel("Adres", { exact: true }).fill(address);
    await control("Adres ara").click();
    await modal.getByRole("button", { name: /Yunus Emre Caddesi.*Çekmeköy/i }).first().click();
    await modal.getByText(/Kapı numarası bulunamadı/).waitFor();
    const pin = modal.locator(".places-map .maplibregl-marker");
    await pin.waitFor();
    await pin.scrollIntoViewIfNeeded();
    const latInput = modal.getByLabel("Enlem");
    const latBefore = await latInput.inputValue();
    const pixel = await pin.boundingBox();
    await page.mouse.move(pixel.x + pixel.width / 2, pixel.y + pixel.height / 2);
    await page.mouse.down();
    await page.mouse.move(pixel.x + pixel.width / 2 + 32, pixel.y + pixel.height / 2 + 35, { steps: 12 });
    await page.mouse.up();
    const markerLat = Number(await latInput.inputValue());
    assert.notEqual(markerLat, Number(latBefore));
    await control("Yeri kaydet").click();
    await heading("Kayıtlı yerler").waitFor();
    await modal.getByText(placeName, { exact: true }).waitFor();
    check("Transitous → cadde sonucu → sürüklenen pin → misafir kaydı");
    await close();
    await page.locator('[data-sekme="yakin"]').click();
    await currentStop();
    const homeShortcuts = page.locator(".nearby-stops .places-shortcuts");
    await homeShortcuts.locator('[data-kayitli="ev"]').waitFor();
    await homeShortcuts.locator('[data-kayitli="is"]').waitFor();
    await homeShortcuts.getByRole("button", { name: placeName, exact: true }).click();
    assert.equal(await page.locator("#yer_nereye").inputValue(), placeName);
    check("Ana ekranda Ev, İş ve özel yer kısayolu; rotaya tek dokunuşla geçiş");
    const from = page.locator('[data-kayitli-alan="nereden"]').filter({ hasText: placeName });
    const to = page.locator('[data-kayitli-alan="nereye"]').filter({ hasText: placeName });
    await from.waitFor();
    await to.waitFor();
    await from.click();
    assert.equal(await page.locator("#yer_nereden").inputValue(), placeName);
    await to.click();
    assert.equal(await page.locator("#yer_nereye").inputValue(), placeName);
    check("Nereden ve Nereye için tek dokunuşla seçim");
    await page.locator("#katmanBtn").click();
    await modal.getByText(`Sürüm ${appVersion}`, { exact: true }).waitFor();
    await modal.locator("#settingsAccount").click();
    await heading("Giriş yap").waitFor();
    await control("Kayıt ol").click();
    await modal.getByLabel("E-posta").fill(body.email);
    await modal.getByLabel("Şifre").fill(body.password);
    const response = page.waitForResponse((r) => r.url().endsWith("/api/auth/register") && r.request().method() === "POST");
    await control("Kayıt ol").click();
    assert.equal((await response).status(), 202);
    registered = true;
    await login();
    await heading("Hesap").waitFor();
    const data = await request("/places", { token: cleanupToken }).then((r) => r.json());
    assert.equal(data.places[0].name, placeName);
    assert.ok(Math.abs(data.places[0].lat - markerLat) < 1e-7);
    assert.equal(data.places[0].address, address);
    check("Kayıt, giriş ve misafir yerinin D1 hesabına aktarılması");
    const workAddress = "İstanbul, Test İş Adresi";
    await addWork(workAddress, "Hesap");
    await modal.locator('[data-move-place="1"][data-step="-1"]').click();
    await modal.locator(".place-row").first().getByText(workAddress, { exact: true }).waitFor();
    await close();
    await page.locator('[data-sekme="yakin"]').click();
    await currentStop();
    assert.equal(await profile.getAttribute("aria-label"), "Hesap");
    assert.equal(await profile.innerText(), body.email[0].toUpperCase());
    await screenshot("oturumlu-ana-ekran");
    await profile.click();
    await heading("Hesap").waitFor();
    await modal.getByText(body.email, { exact: true }).waitFor();
    await screenshot("oturumlu-hesap");
    check("Oturum açıkken İş adresi eklendi ve üste taşındı");
    const download = page.waitForEvent("download");
    await control("Verilerimi indir").click();
    assert.equal((await download).suggestedFilename(), "istanbul-ulasim-account.json");
    await control("Çıkış yap").click();
    await heading("Giriş yap").waitFor();
    assert.equal((await request("/places", { token: cleanupToken })).status, 401);
    await close();
    assert.equal(await profile.getAttribute("aria-label"), "Giriş / Kayıt");
    await page.locator("#katmanBtn").click();
    await modal.locator("#settingsPlaces").click();
    await addWork("İstanbul, Bu Cihazdaki İş Adresi");
    await modal.locator(".places-back").click();
    await modal.locator("#settingsAccount").click();
    await login();
    await heading("Hangi adres kalsın?").waitFor();
    await modal.getByRole("radio", { name: /Hesaptaki adres/ }).check();
    await control("Yerleri birleştir").click();
    await heading("Hesap").waitFor();
    await modal.getByText(address, { exact: true }).waitFor();
    await modal.locator(".place-row").first().getByText(workAddress, { exact: true }).waitFor();
    check("Veri indirme, çıkış, yeniden giriş ve adres çakışmasında hesap kaydını seçme");
    await control("Hesabımı sil").click();
    await heading("Hesabımı sil").waitFor();
    await control("Hesabımı sil").click();
    await heading("Giriş yap").waitFor();
    assert.equal((await request("/account", { token: cleanupToken })).status, 401);
    assert.equal((await request("/auth/login", { method: "POST", body })).status, 401);
    registered = false;
    check("Test hesabı silindi, eski oturum ve yeniden giriş HTTP 401");
    await close();
    await page.locator("#katmanBtn").click();
    await modal.getByRole("button", { name: "English", exact: true }).click();
    await modal.getByText(`Version ${appVersion}`, { exact: true }).waitFor();
    await close();
    assert.equal(await profile.getAttribute("aria-label"), "Sign in / Register");
    await profile.click();
    await heading("Sign in").waitFor();
  } finally {
    if (registered) {
      try {
        if (!cleanupToken || (await request("/account", { token: cleanupToken })).status === 401) {
          cleanupToken = (await (await request("/auth/login", { method: "POST", body })).json()).token;
        }
        assert.ok(cleanupToken, "Could not get a session to clean up the test account");
        assert.equal((await request("/account", { method: "DELETE", token: cleanupToken })).status, 204);
        console.log("  ✓ Test hesabı temizlendi");
      } finally {
        await context.close();
      }
    } else await context.close();
  }
}

try {
  if (screenshots) await mkdir(screenshots, { recursive: true });
  for (const [theme, mode] of modes) {
    console.log(`${origin} — ${theme.toUpperCase()} / ${mode}`);
    await verify(theme, mode);
  }
} finally {
  await browser.close();
}
