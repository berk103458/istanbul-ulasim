import { Bridge } from "../core/bridge.js";
import { favoriteFoldersFor } from "../core/favorites.js";
import { KV } from "../core/storage.js";
import { placeLabel, routePlace } from "../core/savedPlaces.js";
import { t } from "../i18n/index.js";
import { hataMesaji, saat } from "../ui/format.js";
import { Zaman } from "../core/time.js";
import { iconSvg } from "../ui/icons.js";
import { HIZLI_SEMTLER } from "../views/nearbyView.js";
import { toggleStopWatch } from "./notifications.js";
import { aktifYolculuk } from "../core/activeJourney.js";
import { tercihFiltresi, tercihNormalize, varsayilanTercih } from "../core/routePrefs.js";
import { yeniRotaGirisi } from "../views/route/entry.js";

/** Rota planlayıcıyı açmak yeni rota girişidir; biten rota "Son aramalar"da tek dokunuşla durur. */
export function yeniRota(S, sekme) {
  if (sekme !== "rota" || aktifYolculuk()) return;
  const son = yeniRotaGirisi(S.rota);
  if (son) KV.set("sonRota", son);
  document.body.classList.remove("rota-yaziyor");
}

/** Arama satırındaki düğme: kayıtlı yerleri (ev, iş, diğer) açar. Hesap/kayıt yok. */
export function bindHomeProfile(button, openPlaces) {
  if (!button) return;
  const label = t("places.title");
  button.setAttribute("aria-label", label);
  button.title = label;
  button.addEventListener("click", openPlaces);
}

export function bindViewEvents(store, mc, { navigation, panelView, views, pwaInstall, homeSearch, liveLocation = null }) {
  const S = store.get();
  const { sayfa, git, geri, aracAc, selectTab } = navigation;
  let rotaDurakReveal = null;
  const { ciz, getNearbyStop } = panelView;
  const { modal, routeView, disruptionView } = views;

  bindHomeProfile(document.querySelector("#homeProfile"), async () => {
    (await modal.get()).openPlaces();
  });

  document.querySelector("#katmanBtn")?.addEventListener("click", async () => {
    (await modal.get()).openSettings();
  });

  document.addEventListener("click", (e) => {
    // Yakınımda'daki "Konumumu kullan" (izin reddi uyarısı): harita konum düğmesiyle aynı akış.
    if (!e.target.closest?.("[data-konum-iste]")) return;
    store.set({ konumReddedildi: false });
    document.querySelector("#konumBtn")?.click();
  });

  document.querySelector("#konumBtn")?.addEventListener("click", async () => {
    store.set({ konumHata: null, konumReddedildi: false, semt: null, kesifBolge: null, haritaAlanDegisti: false });
    homeSearch?.clearSearch?.();
    homeSearch?.syncAreaSearchButton?.();
    try {
      await mc.benimKonum(false);
      liveLocation?.follow(true, { zoom: 17 });
    } catch (err) {
      store.set({ konumHata: hataMesaji(err) });
    }
    ciz(true);
  });

  document.querySelector("#secimIptal")?.addEventListener("click", (e) => {
    e.stopPropagation();
    routeView.peek()?.secimBitir();
  });

  document.addEventListener("click", async (e) => {
    const installAction = pwaInstall.handleClick(e.target);
    if (installAction) return installAction;

    if (e.target.closest("[data-yeri-yonet]")) return (await modal.get()).savedPlacesList();
    const placeShortcut = e.target.closest("[data-kayitli]");
    if (placeShortcut) {
      const { kayitli: id, kayitliAlan: field = "nereye" } = placeShortcut.dataset;
      const place = S.placeList?.find((entry) => entry.id === id);
      if (place) return (await routeView.get()).setRoutePlace(field, routePlace(place, placeLabel(place.type, place.name)));
      if (id === "ev" || id === "is") return (await modal.get()).savedPlaceEditor(id);
      return;
    }

    if (sayfa().tur === "rayli" && e.target.closest("button[data-ray-sema]")) {
      return git({ tur: "raysem" });
    }

    const refreshDisruptions = e.target.closest("button[data-kesinti-yenile]");
    if (refreshDisruptions) {
      if (sayfa().tur !== "kesinti" || refreshDisruptions.getAttribute("aria-disabled") === "true") return;
      disruptionView.peek()?.refresh();
      return ciz(false);
    }

    const muteLine = e.target.closest("button[data-duyuru-sessiz], button[data-duyuru-sessiz-temizle]");
    if (muteLine && sayfa().tur === "kesinti") {
      const view = disruptionView.peek();
      if ("duyuruSessiz" in muteLine.dataset) view?.toggleMute(muteLine.dataset.duyuruSessiz);
      else view?.unmuteAll();
      return ciz(false);
    }

    const disruptionFilter = e.target.closest("button[data-disruption-filter]");
    if (disruptionFilter) {
      if (sayfa().tur !== "kesinti") return;
      disruptionView.peek()?.setFilter(disruptionFilter.dataset.disruptionFilter);
      return ciz(false);
    }

    const ar = e.target.closest("[data-arac]");
    if (ar && sayfa().tur === "hat") {
      e.stopImmediatePropagation();
      return aracAc(sayfa().hat, ar.dataset.arac);
    }

    const ak = e.target.closest("[data-ak]");
    if (ak) {
      const p = sayfa();
      if (ak.dataset.ak === "takip" && p.tur === "arac") {
        const key = p.hat + "/" + p.kapino;
        const cur = mc.getTakipArac();
        mc.setTakipArac(cur === key ? null : key);
        const a = S.arac.get(key);
        if (mc.getTakipArac() && a) mc.map.setView([a.gor.lat, a.gor.lon], Math.max(mc.map.getZoom(), 15));
        return ciz(false);
      }
      if (ak.dataset.ak === "hat") {
        return git({ tur: "hat", hat: ak.dataset.akhat, yon: ak.dataset.akyon });
      }
    }

    const el = e.target.closest(
      "[data-sekme],[data-geri],[data-yenile],[data-fav],[data-fav-klasor],[data-klasor-yonet],[data-klasor-yonet-hat],[data-hat],[data-yon],[data-gun],[data-durak],[data-odakla],[data-rhat],[data-ist],[data-vhat],[data-ac],[data-tumu],[data-oneri],[data-temizle],[data-ara-ekle],[data-degistir],[data-rotabul],[data-rotabul-alt],[data-rota],[data-zaman],[data-rfiltre],[data-kart-tipi],[data-ucret-gizle],[data-ucret-goster],[data-bacak-durak],[data-rota-durak],[data-rota-paylas],[data-kayitli],[data-kayitli-duzenle],[data-semt],[data-semt-temizle],[data-bulundugum-durak],[data-en-yakin-durak],[data-yakin-durak],[data-fav-durak],[data-akilli-rota],[data-filo-toggle],[data-bildir-hat],[data-bus-kat],[data-vapur-grup],[data-rota-duzenle],[data-son-rota],[data-son-yer],[data-tercih],[data-tercih-tumu],[data-tercih-sifirla],[data-sefer-kaydir]"
    );
    if (!el) return;
    const d = el.dataset;

    if (d.sekme) {
      yeniRota(S, d.sekme);
      selectTab(d.sekme);
      return ciz(true);
    }
    if ("rotaDuzenle" in d) {
      S.rota.formAcik = true;
      await ciz(false);
      document.querySelector("#yer_nereye")?.focus?.({ preventScroll: true });
      return;
    }
    if ("sonRota" in d) {
      const sr = S.rota.sonRota;
      if (!sr?.nereye) return;
      Object.assign(S.rota, { nereden: sr.nereden, ara: null, nereye: sr.nereye, aktif: null, formAcik: false });
      await ciz(true);
      return (await routeView.get()).rotaBul();
    }
    if (d.sonYer != null) {
      const y = S.rota.son?.[+d.sonYer];
      if (!y) return;
      S.rota.aktif = "nereye";
      return (await routeView.get()).yerSec(y);
    }
    if (d.tercih) {
      const [grup, deger] = d.tercih.split(":");
      const p = tercihNormalize(S.rotaTercih);
      p[grup] = deger;
      return tercihKaydet(p);
    }
    if (d.seferKaydir) return seferKaydir(d.seferKaydir);
    if ("tercihSifirla" in d) return tercihKaydet(varsayilanTercih());
    if ("tercihTumu" in d) {
      S.rota.tumunuGoster = true;
      return ciz(false);
    }
    if ("geri" in d) return geri();
    if ("yenile" in d) return ciz(true);
    if ("favKlasor" in d) {
      store.set({ favKlasor: d.favKlasor || null });
      return ciz(false);
    }
    if ("klasorYonet" in d) {
      return (await modal.get()).openFavoriteFolders({ folderId: d.klasorYonet || null });
    }
    if (d.klasorYonetHat) {
      return (await modal.get()).openFavoriteFolders({ line: d.klasorYonetHat });
    }
    if (d.fav) {
      e.stopPropagation();
      const i = S.favoriler.indexOf(d.fav);
      if (i >= 0) S.favoriler.splice(i, 1);
      else S.favoriler.push(d.fav);
      S.favoriteFolders = favoriteFoldersFor(S);
      KV.set("favoriler", S.favoriler);
      const label = t(i >= 0 ? "bus.favAdd" : "bus.favRemove", { hat: d.fav });
      el.setAttribute("aria-pressed", String(i < 0));
      el.setAttribute("aria-label", label);
      el.title = label;
      el.innerHTML = iconSvg(i >= 0 ? "star" : "starFill", 20);
      const p = sayfa();
      if (p.tur === "hat" || (p.tur === "otobus" && S.busKat === "fav")) return ciz(false);
      return;
    }
    if (d.hat) return git({ tur: "hat", hat: d.hat });
    if (d.yon) {
      sayfa().yon = d.yon;
      return ciz(false);
    }
    if (d.gun) {
      sayfa().gun = d.gun;
      return ciz(false);
    }
    if (d.durak != null) {
      const p = sayfa();
      const dd = S.hatVeri[p.hat]?.duraklar?.[p.yon]?.[+d.durak];
      if (!dd) return;
      mc.map.setView([dd.lat, dd.lon], 16);
      mc.map.openPopup([dd.lat, dd.lon], mc.durakPopup(p.hat, dd));
      return;
    }
    if (d.odakla) {
      const [hat, kapino] = d.odakla.split("/");
      if (hat && kapino) mc.aracOdakla(hat, kapino);
      return;
    }
    if (d.rhat) return git({ tur: "rhat", id: /^\d+$/.test(d.rhat) ? +d.rhat : d.rhat });
    if (d.ist) return git({ tur: "ist", id: String(d.ist).startsWith("mr:") ? d.ist : +d.ist });
    if (d.vhat) return git({ tur: "vhat", url: d.vhat });
    if (d.ac) {
      Bridge.call("open", { url: d.ac }).catch(() => {});
      return;
    }
    if ("tumu" in d) {
      const p = sayfa();
      p.tumu = !p.tumu;
      return ciz(false);
    }
    if (d.oneri != null) {
      const y = S.rota.gosterilen?.[+d.oneri];
      if (y) (await routeView.get()).yerSec(y);
      return;
    }
    if ("araEkle" in d) {
      S.rota.aktif = "ara";
      S.rota.metin = "";
      S.rota.oneriler = [];
      await ciz(false);
      document.querySelector("#yer_ara")?.focus?.({ preventScroll: true });
      return;
    }
    if (d.temizle === "ara") {
      Object.assign(S.rota, { ara: null, aktif: null, metin: "", sonuclar: null });
      await ciz(false);
      if (S.rota.nereden && S.rota.nereye) return (await routeView.get()).rotaBul();
      return;
    }
    if (d.temizle) {
      S.rota[d.temizle] = null;
      S.rota.aktif = d.temizle;
      S.rota.metin = "";
      S.rota.sonuclar = null;
      return ciz(false);
    }
    if ("degistir" in d) {
      const R = S.rota;
      [R.nereden, R.nereye] = [R.nereye, R.nereden];
      R.aktif = !R.nereden ? "nereden" : !R.nereye ? "nereye" : null;
      R.sonuclar = null;
      ciz(true);
      if (R.nereden && R.nereye) (await routeView.get()).rotaBul();
      return;
    }
    if ("rotabul" in d) return (await routeView.get()).rotaBul();
    if ("rotabulAlt" in d) {
      selectTab("rota");
      return (await routeView.get()).rotaBul();
    }
    if (d.zaman) {
      const R = S.rota;
      if (d.zaman === "simdi") {
        R.zaman = null;
        R.zamanKesin = false;
        ciz(false);
        if (R.nereden && R.nereye) (await routeView.get()).rotaBul();
        return;
      }
      if (!R.zaman) {
        const z = new Date(Date.now() + 3600e3);
        z.setMinutes(Math.ceil(z.getMinutes() / 15) * 15, 0, 0);
        const p2 = (n) => String(n).padStart(2, "0");
        R.zaman = `${z.getFullYear()}-${p2(z.getMonth() + 1)}-${p2(z.getDate())}T${p2(z.getHours())}:${p2(z.getMinutes())}`;
      }
      await ciz(false);
      const zEl = document.querySelector("#zamanSec");
      if (zEl) {
        zEl.focus();
        try {
          zEl.showPicker?.();
        } catch {
          // ignore
        }
      }
      return;
    }
    if (d.rfiltre) {
      S.rota.filtre = d.rfiltre;
      return ciz(false);
    }
    if (d.kartTipi && ["tam", "ogrenci", "ogrenci30", "sosyal"].includes(d.kartTipi)) {
      // Etkin çipe yeniden basmak seçimi kaldırır.
      const kartTipi = S.kartTipi === d.kartTipi ? null : d.kartTipi;
      store.set({ kartTipi });
      KV.set("kartTipi", kartTipi ?? "yok");
      return ciz(false);
    }
    if ("ucretGizle" in d || "ucretGoster" in d) {
      const ucretOzetiGizli = "ucretGizle" in d;
      store.set({ ucretOzetiGizli });
      KV.set("ucretOzetiGizli", ucretOzetiGizli);
      await ciz(false);
      document.querySelector(ucretOzetiGizli ? "[data-ucret-goster]" : "[data-ucret-gizle]")?.focus({ preventScroll: true });
      return;
    }
    if (d.rotaDurak) {
      // Rota adımındaki durak adı: harita durağa gider; tam açık alt panel yarıya iner ve durak
      // panelin altında kalıyorsa harita onu görünür banda kaydırır.
      const p = sayfa();
      const [i, kind, k] = d.rotaDurak.split(":");
      const b = p.route?.bacaklar?.[+i];
      const { bacakDurakKonumu } = await import("../views/route/shared.js");
      const durak = b && bacakDurakKonumu(b, kind, +k);
      if (!durak) return;
      if (navigation.panelKonum?.() === "genis") navigation.panelAyarla?.("normal");
      mc.rotaDurakGoster(durak, { hat: b.tur === "vapur" ? t("nav.vapur") : [b.hat, ...(b.ekHat || [])].filter(Boolean).join(" / "), renk: b.renk });
      clearTimeout(rotaDurakReveal);
      rotaDurakReveal = setTimeout(() => {
        const panel = document.querySelector("#panel")?.getBoundingClientRect?.();
        const H = window.innerHeight || 0;
        if (panel && panel.width < (window.innerWidth || 0) * 0.9) return; // masaüstü yan panel
        mc.map.revealPoint?.(durak, { bottom: panel ? Math.max(0, H - panel.top) : 0 });
      }, 360);
      return;
    }
    if (d.rota != null) return git({ tur: "rdetay", i: +d.rota });
    if (d.bacakDurak != null) {
      const p = sayfa();
      const i = +d.bacakDurak;
      p.acikBacak = p.acikBacak === i ? null : i;
      return ciz(false);
    }
    if (d.rotaPaylas != null) return (await routeView.get()).shareRoute(+d.rotaPaylas);
    if (d.akilliRota) {
      const target = S.savedPlaces?.[d.akilliRota];
      if (target) return (await routeView.get()).setRoutePlace("nereye", target);
      return;
    }
    if ("filoToggle" in d) {
      store.set({ filoRadar: !S.filoRadar });
      if (S.filoRadar) await mc.filoRadarYukle(true);
      else mc.filoKatmani.clearLayers();
      return ciz(false);
    }
    if (d.bildirHat) {
      // Yalnız düğme güncellenir; tam panel çizimi kaydırmayı ve odağı sıfırlıyordu.
      toggleStopWatch(d, el);
      return;
    }
    if (d.semt) {
      const hub = HIZLI_SEMTLER.find((s) => s.ad === d.semt);
      if (!hub) return;
      const same = S.semt?.ad === hub.ad || S.kesifBolge?.ad === hub.ad;
      const nextHub = same ? null : hub;
      store.set({
        semt: nextHub,
        kesifBolge: nextHub ? { ...nextHub, zoom: 15, kaynak: "semt" } : null,
        haritaAlanDegisti: false,
      });
      homeSearch?.syncAreaSearchButton?.();
      if (nextHub) mc.map.setView([hub.lat, hub.lon], 15);
      else if (S.ben) mc.map.setView([S.ben.lat, S.ben.lon], 15);
      return ciz(false);
    }
    if ("semtTemizle" in d) {
      store.set({ semt: null, kesifBolge: null, haritaAlanDegisti: false });
      homeSearch?.clearSearch?.();
      homeSearch?.syncAreaSearchButton?.();
      if (S.ben) mc.map.setView([S.ben.lat, S.ben.lon], 15);
      return ciz(false);
    }
    if ("bulundugumDurak" in d) {
      if (S.bulundugumDurak) return (await modal.get()).openStopBoard(S.bulundugumDurak);
      return;
    }
    if ("enYakinDurak" in d) {
      if (S.enYakinDurak) return (await modal.get()).openStopBoard(S.enYakinDurak);
      return;
    }
    if (d.yakinDurak != null) {
      const st = getNearbyStop(+d.yakinDurak);
      if (!st) return;
      return (await modal.get()).openStopBoard(st);
    }
    if (d.favDurak != null) {
      const st = S.favoriDuraklar?.[+d.favDurak];
      if (st) return (await modal.get()).openStopBoard(st);
      return;
    }
    if (d.busKat) {
      store.set({ busKat: d.busKat });
      return ciz(false);
    }
    if (d.vapurGrup) {
      store.set({ vapurGrup: d.vapurGrup });
      return ciz(false);
    }
  });

  const aracBacaklari = (x) => (x?.bacaklar || []).filter((b) => b.tur !== "yuru");
  const binisDk = (x) => aracBacaklari(x)[0]?.kalkis;
  /** Aynı araç dizisi mi; birleşik gösterilen hatlar ("18D / 18K") aynı güzergâh sayılır. */
  function ayniGuzergah(x, y) {
    const hatlar = (b) => [b.hat || "", ...(b.ekHat || [])];
    const [a, c] = [aracBacaklari(x), aracBacaklari(y)];
    return a.length === c.length && a.every((b, i) => b.tur === c[i].tur && hatlar(b).some((h) => hatlar(c[i]).includes(h)));
  }

  let kaydiriliyor = false;
  /**
   * Rota detayında aynı güzergâhın önceki/sonraki seferi: arama, ilk araca yetişecek yürüyüş payı
   * düşülerek (bekleme değil) tarifeyle yinelenir. Bulunamazsa söylenir; sefer uydurulmaz. Arama
   * yalnız bu sayfa içindir: bitince formun zaman modu ve sonuç listesi eski hâline döner.
   */
  async function seferKaydir(yon) {
    const p = sayfa();
    const ilk = aracBacaklari(p.route)[0];
    if (kaydiriliyor || !ilk || !Number.isFinite(ilk.kalkis)) return;
    const R = S.rota;
    const bacaklar = p.route.bacaklar;
    const yuru = bacaklar.slice(0, bacaklar.indexOf(ilk)).reduce((dk, b) => dk + (b.varis - b.kalkis), 0);
    // Rota dakikaları aramanın yapıldığı güne göredir (ileri tarih seçildiyse o gün).
    const taban = R.zaman ? new Date(R.zaman) : new Date();
    taban.setSeconds(0, 0);
    const tabanDk = Zaman.simdi(taban);
    const enErken = tabanDk + Math.floor((Date.now() - taban.getTime()) / 60e3) + 1;
    const goster = (route, zaman) => {
      p.route = route;
      p.kaydirZaman = zaman;
      p.kaydirMesaj = t("route.shiftShown", { time: saat(binisDk(route)) });
      return ciz(true);
    };

    if (yon === "onceki") {
      // "Sonraki" ile geçilen sefere aramadan dönülür (hâlâ yetişilebiliyorsa).
      const onceki = p.kaydirGecmis?.pop();
      if (onceki && binisDk(onceki.route) - yuru >= enErken - 1) return goster(onceki.route, onceki.zaman);
      p.kaydirGecmis = [];
      if (ilk.kalkis - yuru <= enErken) {
        p.kaydirMesaj = t("route.shiftNone");
        return ciz(false);
      }
    }

    kaydiriliyor = true;
    const { zaman, zamanKesin, sonuclar, durum, hesaplandi, filtre, tumunuGoster } = R;
    let aranan = null;
    let secim = null;
    try {
      p.kaydirMesaj = t("route.shiftSearching");
      await ciz(false);
      const rota = await routeView.get();
      const ara = async (dk) => {
        const z = new Date(taban.getTime() + (dk - tabanDk) * 60e3);
        const p2 = (n) => String(n).padStart(2, "0");
        aranan = `${z.getFullYear()}-${p2(z.getMonth() + 1)}-${p2(z.getDate())}T${p2(z.getHours())}:${p2(z.getMinutes())}`;
        R.zaman = aranan;
        R.zamanKesin = true;
        await rota.rotaBul();
        return (R.sonuclar || [])
          .filter((x) => !x.gecersiz && ayniGuzergah(x, p.route) && (yon === "sonraki" ? binisDk(x) > ilk.kalkis : binisDk(x) < ilk.kalkis))
          .sort((a, b) => binisDk(a) - binisDk(b))
          .map((route) => ({ route, zaman: aranan }));
      };
      if (yon === "sonraki") {
        secim = (await ara(Math.max(enErken, Math.ceil(ilk.kalkis + 1 - yuru))))[0];
      } else {
        // Arama verilen andan sonraki ilk seferi bulur: geriye genişleyen pencereyle bir önceki sefer aranır.
        for (const geriDk of [15, 30, 60, 180]) {
          const dk = Math.max(enErken, Math.floor(ilk.kalkis - geriDk - yuru));
          secim = (await ara(dk)).at(-1);
          if (secim || dk === enErken || sayfa() !== p) break;
        }
        // Pencerede birden çok sefer varsa şimdikinin hemen öncesine kadar ilerlenir.
        const tarifeli = ilk.iett || ilk.kaynak === "transitous" || ilk.tur === "vapur";
        for (let i = 0; tarifeli && secim && i < 3 && sayfa() === p; i++) {
          const dk = Math.ceil(binisDk(secim.route) + 1 - yuru);
          const daha = dk < ilk.kalkis - yuru ? (await ara(dk)).at(-1) : null;
          if (!daha || binisDk(daha.route) <= binisDk(secim.route)) break;
          secim = daha;
        }
      }
    } finally {
      kaydiriliyor = false;
      // Kullanıcı bu sırada başka bir zaman seçtiyse onun seçimi kalır.
      if (R.zaman === aranan) Object.assign(R, { zaman, zamanKesin, sonuclar, durum, hesaplandi, filtre, tumunuGoster });
    }
    if (sayfa() !== p) return sayfa().tur === "rota" ? ciz(false) : undefined;
    if (!secim) {
      p.kaydirMesaj = t("route.shiftNone");
      return ciz(false);
    }
    if (yon === "sonraki") p.kaydirGecmis = [...(p.kaydirGecmis || []), { route: p.route, zaman: p.kaydirZaman }];
    return goster(secim.route, secim.zaman);
  }
  /** Rota tercihi değişti: cihazda saklanır, sonuç listesi yeni tercihle yeniden sıralanıp süzülür. */
  function tercihKaydet(p) {
    const n = tercihNormalize(p);
    store.set({ rotaTercih: n });
    KV.set("rotaTercih", n);
    S.rota.filtre = tercihFiltresi(n);
    S.rota.tumunuGoster = false;
    return ciz(false);
  }

  // Tercihler paneli açık/kapalı durumu yeniden çizimde korunur ("toggle" kabarmaz: yakalama evresi).
  document.addEventListener(
    "toggle",
    (e) => {
      if (e.target?.classList?.contains("rota-tercih")) S.rota.tercihAcik = e.target.open;
    },
    true
  );

  document.addEventListener("change", async (e) => {
    const tg = e.target;
    if (tg?.dataset?.tercihArac) {
      const p = tercihNormalize(S.rotaTercih);
      p.araclar[tg.dataset.tercihArac] = tg.checked;
      return tercihKaydet(p);
    }
    if (tg?.dataset && "tercihYuru" in tg.dataset) {
      const p = tercihNormalize(S.rotaTercih);
      p.yurumeSiniri = tg.value ? Number(tg.value) : null;
      return tercihKaydet(p);
    }
    // Erişilebilir rota tercihi değişince arama kendiliğinden yinelenir ("Rota Bul" düğmesi yok).
    if (tg?.id === "route-accessibility-preference" && S.rota.nereden && S.rota.nereye) {
      setTimeout(async () => (await routeView.get()).rotaBul(), 0);
    }
  });

  document.addEventListener("change", async (e) => {
    if (e.target.id !== "zamanSec") return;
    const R = S.rota;
    R.zaman = e.target.value || null;
    if (R.nereden && R.nereye) (await routeView.get()).rotaBul();
    else ciz(false);
  });

  // Çevrimdışı şemanın hat/istasyon kutuları ve otobüs araması: rota alanındaki gibi, yazarken alt
  // sayfa tam açılır ve alt gezinme gizlenir; odak çıkınca ikisi de eski hâline döner.
  const yazmaAlani = (el) => el?.id === "ara" || /^rail-combo-\d+-input$/.test(el?.id || "");
  let yazmaOncesi = null;
  let yazmaZaman = null;
  function yazmayiBitir() {
    clearTimeout(yazmaZaman);
    // Gecikme: dokunulan düğmenin click'i yerleşim değişmeden işlensin; yeniden çizim odağı geri verebilsin.
    yazmaZaman = setTimeout(() => {
      const etkin = document.activeElement;
      if (!yazmaOncesi || yazmaAlani(etkin)) return;
      const { konum } = yazmaOncesi;
      yazmaOncesi = null;
      if (etkin?.dataset?.alan) return;
      document.body.classList.remove("rota-yaziyor");
      if (konum && konum !== "genis" && navigation.panelKonum?.() === "genis") navigation.panelAyarla?.(konum);
    }, 150);
  }
  document.addEventListener("focusout", (e) => {
    if (yazmaAlani(e.target)) yazmayiBitir();
  });
  // Ekran klavyesindeki "Ara/Git": öneri seçimi girişin kendi dinleyicisinde işlendi, yazma biter.
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && yazmaOncesi && yazmaAlani(e.target)) e.target.blur();
  });
  // Android'in geri tuşu klavyeyi kapatır ama odağı kutuda bırakır; focusout gelmez. Görünür alan
  // aynı genişlikte belirgin büyürse klavye kapanmıştır: odak bırakılır, gezinme geri gelir.
  // Klavye açılırken WebView yüksekliği bir an iki kat küçülüp toparlanır: yalnız yerleşen değere bakılır.
  const KLAVYE_PAYI = 120;
  let enKisa = null;
  let boyutZaman = null;
  function klavyeKapandiMi() {
    const { width, height, scale } = globalThis.visualViewport;
    const en = Math.round(width * scale);
    const boy = height * scale;
    const etkin = document.activeElement;
    if (!yazmaOncesi || !yazmaAlani(etkin) || enKisa?.en !== en || boy < enKisa.boy) {
      enKisa = { en, boy };
      return;
    }
    if (boy - enKisa.boy < KLAVYE_PAYI) return;
    enKisa = { en, boy };
    etkin.blur();
  }
  globalThis.visualViewport?.addEventListener("resize", () => {
    clearTimeout(boyutZaman);
    boyutZaman = setTimeout(klavyeKapandiMi, 250);
  });
  document.addEventListener("focusin", (e) => {
    if (yazmaAlani(e.target)) {
      // Dokunmatik olmayan cihazda ekran klavyesi yoktur: yerleşim değişmez.
      if (!navigator.maxTouchPoints) return;
      clearTimeout(yazmaZaman);
      yazmaOncesi ??= { konum: navigation.panelKonum?.() };
      document.body.classList.add("rota-yaziyor");
      if (navigation.panelKonum?.() !== "genis") navigation.panelAyarla?.("genis");
      return;
    }
    const alan = e.target.dataset?.alan;
    if (!alan) return;
    const R = S.rota;
    // Yazarken alt sayfa tam açılır, alt gezinme gizlenir: öneriler klavyenin altında kalmasın.
    document.body.classList.add("rota-yaziyor");
    if (navigation.panelKonum?.() !== "genis") navigation.panelAyarla?.("genis");
    if (R.aktif === alan) return;
    R.aktif = alan;
    R.metin = "";
    R.oneriler = [];
    ciz(false);
  });

  let aramaZaman = null;
  document.addEventListener("input", async (e) => {
    if (e.target.dataset?.alan) {
      S.rota.metin = e.target.value;
      (await routeView.get()).yerAramaYap();
      return;
    }
    if (e.target.id === "ara") {
      store.set({ arama: e.target.value });
      clearTimeout(aramaZaman);
      aramaZaman = setTimeout(() => ciz(false), 220);
    } else if (e.target.id === "rayliAra") {
      store.set({ rayliArama: e.target.value });
      clearTimeout(aramaZaman);
      aramaZaman = setTimeout(() => ciz(false), 200);
    } else if (e.target.id === "vapurAra") {
      store.set({ vapurArama: e.target.value });
      clearTimeout(aramaZaman);
      aramaZaman = setTimeout(() => ciz(false), 200);
    }
  });
}
