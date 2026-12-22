// BeMu introsu (?bemu-intro=1): çizim worker'da, ana iş parçacığı donsa da kareler akar; worker
// çalışmazsa aynı çizim ana iş parçacığında oynar.
import { expect, test } from "@playwright/test";
import { trackPageErrors } from "./helpers.mjs";

const isIntroWorker = (worker) => worker.url().includes("bemuIntroWorker-");
const openWorkers = (page) => page.workers().filter(isIntroWorker).length;
const appContent = (page) => page.locator("#icerik > :not(#ilkEkran)").first();

// Worker'ın her karesinin zamanını kaydeder (yalnız testte betiğin başına eklenir).
const RECORD_FRAMES = `self.__frames = [];
{
  const raf = self.requestAnimationFrame.bind(self);
  self.requestAnimationFrame = (f) => raf((t) => {
    self.__frames.push(performance.timeOrigin + performance.now());
    f(t);
  });
}
`;

/** Yalnız derlenmiş dosyalar sunulur; /api ve dış istekler 503 (canlı servise gidilmez). */
async function mockAll(page, baseURL, { missingWorker = false } = {}) {
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== baseURL || url.pathname.startsWith("/api/")) return route.fulfill({ status: 503, body: "" });
    if (!url.pathname.includes("/bemuIntroWorker-")) return route.continue();
    if (missingWorker) return route.fulfill({ status: 404, body: "" });
    const response = await route.fetch();
    return route.fulfill({ response, body: RECORD_FRAMES + (await response.text()) });
  });
}

/** Sayfayı introyla açar; çizim yolu ve kaldırılma anı window.__intro'da toplanır. */
async function openIntro(page, baseURL, { reducedMotion = "no-preference", ...options } = {}) {
  await mockAll(page, baseURL, options);
  await page.emulateMedia({ reducedMotion });
  await page.addInitScript(() => {
    const intro = { modes: [], seen: false, removed: false };
    window.__intro = intro;
    new MutationObserver(() => {
      const root = document.getElementById("bemu-intro");
      const mode = root?.dataset.cizim;
      if (mode && !intro.modes.includes(mode)) intro.modes.push(mode);
      if (root) intro.seen = true;
      else if (intro.seen) intro.removed = true;
    }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-cizim"] });
  });
  await page.goto("/?bemu-intro=1", { waitUntil: "commit" });
}

/** Intro kalktı, uygulama göründü. */
async function expectClosed(page) {
  await page.waitForFunction(() => window.__intro.removed);
  await expect(page.locator("#bemu-intro")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveClass(/bemu-intro-on/);
  await expect(appContent(page)).toBeVisible();
  return page.evaluate(() => window.__intro.modes);
}

test("ana iş parçacığı 400 ms donarken worker kare üretmeye devam eder", async ({ page, baseURL }) => {
  const errors = trackPageErrors(page);
  const opened = page.waitForEvent("worker", isIntroWorker);
  await openIntro(page, baseURL);
  const worker = await opened;
  await expect.poll(() => worker.evaluate(() => self.__frames.length), { intervals: [30] }).toBeGreaterThan(3);
  const [from, to] = await page.evaluate(() => {
    const start = performance.now();
    while (performance.now() - start < 400);
    return [performance.timeOrigin + start, performance.timeOrigin + performance.now()];
  });
  const frames = await worker.evaluate(() => self.__frames);
  // Ana iş parçacığında çizilseydi 0 olurdu; yazılımla çizen yavaş makinede bile birkaç kare gelir.
  expect(frames.filter((t) => t > from && t < to).length).toBeGreaterThanOrEqual(3);

  expect(await expectClosed(page)).toEqual(["worker"]);
  await expect.poll(() => openWorkers(page)).toBe(0);
  expect(errors).toEqual([]);
});

test("dokununca intro hemen kapanır ve worker sonlanır", async ({ page, baseURL }) => {
  await openIntro(page, baseURL);
  // Dokunuşun etkisi aynı görevde ölçülür: animasyonun kendi bitişiyle karışmaz.
  const state = await page.waitForFunction(() => {
    const root = document.getElementById("bemu-intro");
    if (!root) return null;
    const before = root.style.opacity;
    root.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    return { before, after: root.style.opacity, on: document.documentElement.classList.contains("bemu-intro-on") };
  });
  expect(await state.jsonValue()).toEqual({ before: "", after: "0", on: false });
  await expectClosed(page);
  await expect.poll(() => openWorkers(page)).toBe(0);
});

test("OffscreenCanvas yoksa intro ana iş parçacığında oynar ve kapanır", async ({ page, baseURL }) => {
  const errors = trackPageErrors(page);
  await page.addInitScript(() => {
    delete HTMLCanvasElement.prototype.transferControlToOffscreen;
  });
  await openIntro(page, baseURL);
  expect(await expectClosed(page)).toEqual(["main"]);
  expect(errors).toEqual([]);
});

test("worker betiği yüklenemezse yedek yola geçer", async ({ page, baseURL }) => {
  await openIntro(page, baseURL, { missingWorker: true });
  expect(await expectClosed(page)).toEqual(["worker", "main"]);
});

test("ekran döndürülünce worker yeni boyutta çizer", async ({ page, baseURL }) => {
  await openIntro(page, baseURL);
  await page.locator("#bemu-intro").waitFor();
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForFunction(() => document.querySelector("#bemu-intro canvas")?.width === 844);
  expect(await expectClosed(page)).toEqual(["worker"]);
});

test("hareket azaltmada durağan logo gösterilir ve kapanır", async ({ page, baseURL }) => {
  await openIntro(page, baseURL, { reducedMotion: "reduce" });
  expect(await expectClosed(page)).toEqual(["worker"]);
});

test("web sitesi intro kodunu indirmez", async ({ page, baseURL }) => {
  const requests = [];
  page.on("request", (request) => requests.push(new URL(request.url()).pathname));
  await mockAll(page, baseURL);
  await page.goto("/");
  await expect(appContent(page)).toBeVisible();
  expect(requests.filter((path) => /bemu/i.test(path))).toEqual([]);
  await expect(page.locator("#bemu-intro")).toHaveCount(0);
});
