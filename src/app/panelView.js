import { perfMark } from "../core/perfMarks.js";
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
    <button type="button" class="btn ikon" data-geri aria-label="${esc(t("common.back"))}">${iconSvg("chevronLeft", 20)}</button>
    <h1 class="route-mast-direction">${from && to ? `${esc(from)} <span aria-hidden="true">→</span> ${esc(to)}` : esc(t("appearance.routeResult"))}</h1>
    <button type="button" class="btn ikon" data-rota-paylas="${esc(page.i)}" aria-label="${esc(t("common.share"))}">${iconSvg("share", 20)}</button>`;
  if (mast.titleMarkup !== html) {
    mast.innerHTML = html;
    mast.titleMarkup = html;
  }
}

const LINE_PAGES = ["otobus", "rayli", "vapur"];

// index.html'deki statik dizin bağlantıları (/otobus/, /metro/ …) JS'siz taranabilsin diye
// #icerik içinde gelir; çizimler #icerik'i yeniden yazdığı için düğüm burada tutulup ana ve
// hat listesi sayfalarının sonuna geri eklenir. Yerel uygulamada bu sayfalar pakette yok.
// Ana'da dizin, açıklama ve SSS (#siteHakkinda) tek kapalı satırda (#siteDetay) durur; öbür
// sayfalarda yalnız dizin görünür. Resmî olmama beyanı ve hukuk bağlantıları (#siteBeyan) hep açıktadır.
const DIRECTORY_PAGES = new Set(["yakin", "duraklar", ...LINE_PAGES]);
function takeSiteDirectory() {
  const root = document.getElementById("siteAlt");
  root?.remove();
  if (!root || globalThis.Capacitor?.isNativePlatform?.()) return null;
  const [details, label, nav, about] = ["siteDetay", "siteDetayBaslik", "siteDizin", "siteHakkinda"]
    .map((id) => root.querySelector(`#${id}`));
  return {
    root,
    show(home, pageChanged) {
      if (pageChanged) details.open = false;
      label.textContent = t("common.aboutFaq");
      label.lang = getLang();
      if (home) {
        about.before(nav);
        root.prepend(details);
      } else {
        details.remove();
        root.prepend(nav);
      }
      return root;
    },
  };
}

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

// Containers whose data-* key identifies a list item; an inner button's focus is restored by
// finding the same container after a redraw.
const KEYED_HOSTS = "[data-yakin-durak],[data-rota],[data-hat],[data-durak],[data-ist],[data-rhat],[data-vhat],[data-kayitli]";

export function createPanelView(S, mc, views, { sayfa }, pwaInstall) {
  const { nearbyView, routeView, busView, railView, offlineRailView, ferryView, disruptionView } = views;
  let cizimNo = 0;
  let nearbyCache = [];
  let offlineRail;
  const siteDirectory = takeSiteDirectory();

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
      // Hat ve rota detayında haritada yalnız o hattın / rotanın çizgisi ve durakları kalır.
      mc.setLineView?.(p.tur === "hat" || p.tur === "rdetay");
      mc.haritaTemizle();
      const ic = document.querySelector("#icerik");
      if (ic) ic.scrollTop = 0;
      routeView.peek()?.secimBitir();
    }

    const ic = document.querySelector("#icerik");
    if (!ic) return;

    const routes = {
      yakin: (x, i, n) => nearbyView.render(x, i, n),
      duraklar: (x, i, n) => nearbyView.render(x, i, n),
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
      // Focus restore key: the focused element's own data-* attributes, or (for an inner
      // button such as a card's main action) its nearest ancestor's plus its position there.
      const dataAttrs = (el) => [...el.attributes].filter(({ name }) => name.startsWith("data-"));
      const focusHost = !sayfaDegisti && !id && ic.contains(aktif)
        ? (dataAttrs(aktif).length ? aktif : aktif.closest(KEYED_HOSTS))
        : null;
      const focusAttrs = focusHost && ic.contains(focusHost) ? dataAttrs(focusHost) : [];
      const focusInner = focusHost && focusHost !== aktif
        ? [...focusHost.querySelectorAll("button, a[href], [tabindex]")].indexOf(aktif)
        : -1;
      const scrollTop = sayfaDegisti ? 0 : ic.scrollTop;

      // Aynı sayfanın yenilenmesinde değişmeyen durum/hata kutuları yeniden duyurulmasın.
      const announced = sayfaDegisti ? null : announcedLiveRegions(ic);
      ic.innerHTML = pwaInstall.renderBanner() + html;
      muteRepeatedLiveRegions(ic, announced);
      if (siteDirectory && DIRECTORY_PAGES.has(p.tur)) {
        const refocus = !sayfaDegisti && siteDirectory.root.contains(aktif);
        ic.append(siteDirectory.show(p.tur === "yakin", sayfaDegisti));
        // Aynı sayfanın yenilenmesi düğümü söküp takar: klavye odağı satırda ya da bağlantıda kalsın.
        if (refocus) aktif.focus({ preventScroll: true });
      }
      // Same-page redraw (live refresh, toggles): keep the reader's place.
      if (!sayfaDegisti && scrollTop && ic.scrollTop !== scrollTop) ic.scrollTop = scrollTop;
      syncPageTitle(p);
      if ((p.tur === "yakin" || p.tur === "duraklar") && ic.querySelector(".pano-satir, .nearby-stops .liste")) perfMark("app:nearby-first-list");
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
          (focusInner >= 0 || el.tabIndex >= 0) && focusAttrs.every(({ name, value }) => el.getAttribute(name) === value)
        );
        const inner = replacement && focusInner >= 0
          ? replacement.querySelectorAll("button, a[href], [tabindex]")[focusInner]
          : null;
        (inner || (replacement?.tabIndex >= 0 ? replacement : null))?.focus({ preventScroll: true });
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
