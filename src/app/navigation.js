import { aktifYolculuk } from "../core/activeJourney.js";

/** Alt menünün "Hatlar" grubundaki sekmeler (Faz 4: 6 sekme → 4). */
export const LINE_TABS = Object.freeze(["otobus", "rayli", "vapur"]);

/** Menüde etkin görünecek düğme: hat sekmeleri "hatlar" altında toplanır. */
export function navGroup(sekme) {
  // Rota ayrı bir sekme değil: Ana'nın içinden açılır.
  return LINE_TABS.includes(sekme) ? "hatlar" : sekme === "rota" ? "yakin" : sekme;
}

/** "hatlar" seçimini gerçek sekmeye çevirir; S.sekme hiçbir zaman "hatlar" olmaz. */
export function resolveTab(sekme, lastLineTab) {
  if (sekme !== "hatlar") return sekme;
  return LINE_TABS.includes(lastLineTab) ? lastLineTab : "otobus";
}

export function createNavigation(store, mc, { panelKonum, panelAyarla }, ciz) {
  const S = store.get();

  function sayfa() {
    return S.yigin.length ? S.yigin[S.yigin.length - 1] : { tur: S.sekme };
  }

  function syncNav() {
    const group = navGroup(S.sekme);
    document.querySelectorAll("#sekmeler button[data-sekme]").forEach((b) => {
      const active = b.dataset.sekme === group;
      b.classList.toggle("aktif", active);
      if (active) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
  }

  /** "hatlar" bir sekme değil, gruptur: son kullanılan hat sekmesine (varsayılan otobüs) gider. */
  function selectTab(sekme) {
    const resolved = resolveTab(sekme, S.hatSekme);
    const patch = { sekme: resolved, yigin: [] };
    // Canlı yolculuk sürüyorsa Rota sekmesi o yolculuğun detayını açar (iptal edilmeden kaybolmaz).
    const aktif = resolved === "rota" ? aktifYolculuk() : null;
    if (aktif?.route?.bacaklar?.length) patch.yigin = [{ tur: "rdetay", route: aktif.route, aktifYolculuk: true }];
    if (LINE_TABS.includes(resolved)) patch.hatSekme = resolved;
    store.set(patch);
    syncNav();
  }

  function git(s) {
    store.set({ yigin: [...S.yigin, s] });
    try {
      history.pushState({ depth: S.yigin.length, sekme: S.sekme }, "");
    } catch {
      // ignore history errors in restricted contexts
    }
    ciz(true);
  }

  // geri() tarayıcı geçmişini de bir adım geri alır; o adımın popstate'i ikinci bir geri sayılmaz.
  let kendiPop = false;

  function geri(fromPop = false) {
    if (fromPop && kendiPop) return;
    if (!S.yigin.length) {
      // Rota formunun geri düğmesi Ana'ya döner.
      if (S.sekme === "rota") {
        selectTab("yakin");
        ciz(true);
      }
      return;
    }
    store.set({ yigin: S.yigin.slice(0, -1) });
    if (!fromPop) {
      try {
        if (history.state?.depth > 0) {
          kendiPop = true;
          // platformEvents'in dinleyicisi daha önce kayıtlıdır: önce o çalışır, sonra işaret iner.
          globalThis.addEventListener?.("popstate", () => { kendiPop = false; }, { once: true });
          history.back();
        }
      } catch {
        // ignore
      }
    }
    ciz(true);
  }

  /** Android geri tuşu, geçmiş boşken: başka sekmedeyse Ana'ya döner; zaten Ana'daysa false (uygulamadan çıkılır). */
  function anayaDon() {
    if (S.sekme === "yakin") return false;
    selectTab("yakin");
    ciz(true);
    return true;
  }

  function aracAc(hat, kapino) {
    if (panelKonum() === "tam") panelAyarla("normal");
    const yeni = { tur: "arac", hat, kapino };
    // Tek odak yolu: araç işareti, hat listesindeki araç ve aracOdakla buradan geçer.
    mc.enterLineFocus({ hat, kapino, yon: S.arac?.get(hat + "/" + kapino)?.yon });
    if (sayfa().tur === "arac") {
      store.set({ yigin: [...S.yigin.slice(0, -1), yeni] });
      ciz(true);
    } else {
      git(yeni);
    }
  }

  /**
   * Hat odağından çıkış (şerit kapat, boş harita dokunuşu, Escape): araç sayfasındaysa
   * geri() ile önceki panele dönülür; ciz(true) odağı kapatıp katmanları geri yükler.
   */
  function odakKapat() {
    if (sayfa().tur === "arac") {
      geri();
      return true;
    }
    return mc.exitLineFocus();
  }

  return { sayfa, syncNav, selectTab, git, geri, anayaDon, aracAc, odakKapat, hasHistory: () => S.yigin.length > 0 || S.sekme === "rota", panelKonum, panelAyarla };
}
