import { getLang, t } from "../i18n/index.js";
import { announcedLiveRegions, muteRepeatedLiveRegions } from "../ui/liveRegions.js";
import { syncPageTitle } from "../ui/pageTitle.js";
import { esc } from "../ui/html.js";
import { skeleton } from "../ui/components/index.js";
import { hataMesaji } from "../ui/format.js";
import { iconSvg } from "../ui/icons.js";
import { renderHomeHeader } from "../ui/appearance.js";
import { DEFAULT_HUB } from "../views/nearbyView.js";
import "../styles/offlineRailScreen.css";

export function baslikHTML(metin, geriVar, ek = "") {
  return `
    <div class="u-mt-4 baslik-satir">
      <div class="u-flex u-items-center u-gap-8 u-min-w-0 u-grow">
        ${geriVar ? `<button class="u-square-36 btn ikon" data-geri aria-label="${esc(t("common.back"))}">${iconSvg("chevronLeft", 18)}</button>` : ""}
        <h2>${metin}</h2>
      </div>
      ${ek}
    </div>`;
}

function updateRouteMast(state, page) {
  const mast = document.querySelector("#routeMast");
  if (page.tur !== "rdetay") {
    if (mast.titleMarkup) {
      mast.replaceChildren();
      mast.titleMarkup = "";
    }
    return;
  }
  const route = page.route || state.rota.gosterilenSonuclar?.[page.i] || state.rota.sonuclar?.[page.i];
  const from = state.rota.nereden?.ad || route?.bacaklar?.[0]?.from?.ad;
  const to = state.rota.nereye?.ad || route?.bacaklar?.at(-1)?.to?.ad;
  const html = `
    <div class="route-mast-tools">
      <button type="button" class="btn ikon" data-geri aria-label="${esc(t("common.back"))}">${iconSvg("chevronLeft", 18)}</button>
      <span>${esc(t("appearance.routeResult"))}</span>
      <button type="button" class="btn ikon" data-rota-paylas="${esc(page.i)}" aria-label="${esc(t("common.share"))}">${iconSvg("share", 18)}</button>
    </div>
    <h1 class="route-mast-direction">${from && to ? `${esc(from)} <span aria-hidden="true">→</span> ${esc(to)}` : esc(t("appearance.routeResult"))}</h1>
    <div class="route-mast-destination">
      <h1>${esc(to || t("appearance.routeResult"))}</h1>
      ${from ? `<p>${esc(from)}</p>` : ""}
    </div>`;
  if (mast.titleMarkup !== html) {
    mast.innerHTML = html;
    mast.titleMarkup = html;
  }
}

const LINE_PAGES = ["otobus", "rayli", "vapur"];

/** Hatlar alt sekmeleri yalnız hat listesi sayfalarında görünür (#icerik dışında; hata durumunda da kalır). */
export function syncLineSubTabs(page) {
  const bar = document.querySelector("#altSekmeler");
  if (!bar) return;
  const show = LINE_PAGES.includes(page.tur);
  bar.hidden = !show;
  bar.querySelectorAll("button[data-sekme]").forEach((b) => {
    if (b.dataset.sekme === page.tur) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
}

export function onYukle(b, g, ek = "") {
  const ic = document.querySelector("#icerik");
  if (!ic) return;
  ic.innerHTML =
    baslikHTML(b, g, ek) +
    `${skeleton({ cards: 2, rows: 1 })}`;
}

function railSchematicEntry() {
  return `<button type="button" class="btn" data-ray-sema>${esc(t("rail.offlineSchematic"))}</button>`;
}

export function createPanelView(S, mc, views, { sayfa }, pwaInstall) {
  const { nearbyView, routeView, busView, railView, offlineRailView, ferryView, disruptionView } = views;
  let cizimNo = 0;
  let nearbyCache = [];
  let offlineRail;

  async function ciz(sayfaDegisti = false) {
    const no = ++cizimNo;
    const p = sayfa();
    renderHomeHeader(S, p.tur, DEFAULT_HUB);
    updateRouteMast(S, p);
    syncLineSubTabs(p);
    const returnToRail = Boolean(offlineRail && p.tur === "rayli");
    if (offlineRail && p.tur !== "raysem") {
      offlineRail.destroy();
      offlineRail = undefined;
    }
    if (sayfaDegisti) {
      // Değişmez: en üstte araç sayfası varsa hat odağı açıktır; başka her sayfada kapalıdır.
      // (geri, popstate, donanım geri tuşu ve sekme değişimi buradan geçer.)
      if (p.tur === "arac") mc.enterLineFocus({ hat: p.hat, kapino: p.kapino }, { takip: false });
      else mc.exitLineFocus();
      mc.haritaTemizle();
      const ic = document.querySelector("#icerik");
      if (ic) ic.scrollTop = 0;
      routeView.peek()?.secimBitir();
    }

    const ic = document.querySelector("#icerik");
    if (!ic) return;

    const routes = {
      yakin: (x, i, n) => nearbyView.render(x, i, n),
      rota: async (x, i, n) => (await routeView.get()).render(x, i, n),
      rdetay: async (x, i, n) => (await routeView.get()).renderDetail(x, i, n),
      otobus: async (x, i, n) => (await busView.get()).renderList(x, i, n),
      hat: async (x, i, n) => (await busView.get()).renderLine(x, i, n),
      arac: async (x, i, n) => (await busView.get()).renderVehicle(x, i, n),
      rayli: async (x, i, n) => {
        if (i) {
          onYukle(esc(t("rail.title")), false, railSchematicEntry());
          mc.aktifHatlarAyarla([]);
          if (returnToRail) ic.querySelector("[data-ray-sema]").focus({ preventScroll: true });
        }
        const view = await railView.get();
        if (n !== cizimNo) return;
        const list = await view.renderList(x, i, n);
        return baslikHTML(esc(t("rail.title")), false, railSchematicEntry()) + list;
      },
      rhat: async (x, i, n) => (await railView.get()).renderLine(x, i, n),
      ist: async (x, i, n) => (await railView.get()).renderStation(x, i, n),
      vapur: async (x, i, n) => (await ferryView.get()).renderList(x, i, n),
      vhat: async (x, i, n) => (await ferryView.get()).renderLine(x, i, n),
      kesinti: async (x, i, n) => {
        const view = await disruptionView.get();
        if (n === cizimNo) return view.render(x, i);
      },
    };

    try {
      if (p.tur === "raysem") {
        if (offlineRail) {
          offlineRail.setLanguage(getLang());
          ic.querySelector(".baslik-satir h2").textContent = t("rail.title");
          ic.querySelector("[data-geri]").setAttribute("aria-label", t("common.back"));
          return;
        }

        onYukle(esc(t("rail.title")), true);
        const { mountOfflineRailScreen, createRailOfflineLayer } = await offlineRailView.get();
        if (no !== cizimNo) return;
        const host = document.createElement("div");
        ic.innerHTML = baslikHTML(esc(t("rail.title")), true);
        ic.append(host);
        offlineRail = mountOfflineRailScreen(host, { lang: getLang(), mapLayer: createRailOfflineLayer(mc) });
        syncPageTitle(p);
        const heading = host.querySelector("h2");
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
        return;
      }

      const html = await (routes[p.tur] || routes.yakin)(p, sayfaDegisti, no);
      if (no !== cizimNo || html == null) return;

      const aktif = document.activeElement;
      const id = aktif && aktif.id;
      const pos = aktif && aktif.selectionStart;
      const focusAttrs = !sayfaDegisti && !id && ic.contains(aktif)
        ? [...aktif.attributes].filter(({ name }) => name.startsWith("data-"))
        : [];

      // Aynı sayfanın yenilenmesinde değişmeyen durum/hata kutuları yeniden duyurulmasın.
      const announced = sayfaDegisti ? null : announcedLiveRegions(ic);
      ic.innerHTML = pwaInstall.renderBanner() + html;
      muteRepeatedLiveRegions(ic, announced);
      syncPageTitle(p);
      if (p.tur === "rdetay") {
        const summary = ic.querySelector(".route-result-summary");
        document.querySelector("#routeMapSummary").replaceChildren(...(summary ? [summary.cloneNode(true)] : []));
      }
      const disruptionStatus = document.getElementById("disruptionStatus");
      if (disruptionStatus) {
        const status = ic.querySelector("[data-disruption-status]")?.textContent ?? "";
        if (disruptionStatus.textContent !== status) disruptionStatus.textContent = status;
      }

      const disruptionFocus = p.tur === "kesinti" && (sayfaDegisti
        ? aktif?.matches('#sekmeler button[data-sekme="kesinti"]')
        : aktif?.matches(".disruption-panel"));
      if (aktif?.matches("[data-ray-sema]")) {
        ic.querySelector("[data-ray-sema]")?.focus({ preventScroll: true });
      } else if (disruptionFocus) {
        ic.querySelector(".disruption-panel")?.focus({ preventScroll: true });
      } else if (id) {
        const el = document.getElementById(id);
        if (el && el.tagName === "INPUT") {
          el.focus();
          try {
            el.setSelectionRange(pos, pos);
          } catch {
            // ignore
          }
        }
      } else if (focusAttrs.length) {
        const [first] = focusAttrs;
        const replacement = [...ic.querySelectorAll(`[${first.name}]`)].find((el) =>
          el.tabIndex >= 0 && focusAttrs.every(({ name, value }) => el.getAttribute(name) === value)
        );
        replacement?.focus({ preventScroll: true });
      }
    } catch (e) {
      if (no !== cizimNo) return;
      const entryFocused = document.activeElement?.matches("[data-ray-sema]");
      ic.innerHTML =
        baslikHTML(esc(t("common.error")), S.yigin.length > 0, p.tur === "rayli" ? railSchematicEntry() : "") +
        `<div class="duyuru hata"><span class="duyuru-ikon">${iconSvg("alert", 18)}</span><span>${esc(hataMesaji(e))}</span></div>` +
        `<button class="btn" data-yenile>${iconSvg("refresh", 16)} ${esc(t("common.retry"))}</button>`;
      syncPageTitle(p);
      if (entryFocused) ic.querySelector("[data-ray-sema]")?.focus({ preventScroll: true });
    }
  }

  return {
    ciz,
    getCizimNo: () => cizimNo,
    getNearbyStop: (index) => nearbyCache[index],
    setNearbyCache: (list) => {
      nearbyCache = list;
    },
  };
}
