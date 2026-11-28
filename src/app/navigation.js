export function createNavigation(store, mc, { panelKonum, panelAyarla }, ciz) {
  const S = store.get();

  function sayfa() {
    return S.yigin.length ? S.yigin[S.yigin.length - 1] : { tur: S.sekme };
  }

  function syncNav() {
    document.querySelectorAll("#sekmeler button").forEach((b) => {
      const active = b.dataset.sekme === S.sekme;
      b.classList.toggle("aktif", active);
      if (active) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
  }

  function selectTab(sekme) {
    store.set({ sekme, yigin: [] });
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

  function geri(fromPop = false) {
    if (!S.yigin.length) return;
    store.set({ yigin: S.yigin.slice(0, -1) });
    if (!fromPop) {
      try {
        if (history.state?.depth > 0) history.back();
      } catch {
        // ignore
      }
    }
    ciz(true);
  }

  function aracAc(hat, kapino) {
    if (panelKonum() === "tam") panelAyarla("normal");
    const yeni = { tur: "arac", hat, kapino };
    mc.setTakipArac(hat + "/" + kapino);
    if (sayfa().tur === "arac") {
      store.set({ yigin: [...S.yigin.slice(0, -1), yeni] });
      ciz(true);
    } else {
      git(yeni);
    }
  }

  return { sayfa, syncNav, selectTab, git, geri, aracAc, hasHistory: () => S.yigin.length > 0 };
}
