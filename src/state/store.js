import { KV } from "../core/storage.js";
import {
  FavoriteBackupError, decodeFavoriteBackup, encodeFavoriteBackup, favoriteFoldersFor,
  mergeFavorites, validateFavoriteFolders,
} from "../core/favorites.js";
import { setLang } from "../i18n/index.js";
import { tercihFiltresi, tercihNormalize, varsayilanTercih } from "../core/routePrefs.js";

export function createStore(initial = {}) {
  // Existing view and map controllers keep a mutable reference to this state.
  const state = { ...initial };
  const listeners = new Set();

  return {
    get: () => state,
    set(patch) {
      Object.assign(state, patch);
      for (const listener of [...listeners]) {
        if (!listeners.has(listener)) continue;
        try {
          listener(state);
        } catch {
          // Isolate subscriber errors so remaining listeners still run.
        }
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function createAppStore() {
  return createStore({
    sekme: "yakin",
    yigin: [],
    ben: null,
    semt: null,
    kesifBolge: null,
    bulundugumDurak: null,
    enYakinDurak: null,
    enYakinMesafeM: null,
    haritaAlanDegisti: false,
    // Favori hat yok: kullanıcı eklemeden hiçbir hat (canlı araçları, önerileri) açılışta gelmez.
    favoriler: [],
    favoriDuraklar: [],
    favoriteFolders: [],
    durak: {},
    savedPlaces: { ev: null, is: null },
    hatVeri: {},
    canliHata: {},
    arac: new Map(),
    aktifHatlar: new Set(),
    trafik: false,
    ispark: false,
    dolum: false,
    wifi: false,
    kartTipi: "tam",
    ucretOzetiGizli: false,
    rotaTercih: varsayilanTercih(),
    filoRadar: false,
    theme: "system",
    appearance: { theme: "a", onboarded: false },
    mapStyle: "standart",
    proxyUrl: "",
    arama: "",
    busKat: "tumu",
    rayliArama: "",
    vapurArama: "",
    vapurGrup: "Tümü",
    rota: {
      nereden: null,
      nereye: null,
      aktif: null,
      metin: "",
      oneriler: [],
      sonuclar: null,
      gosterilenSonuclar: null,
      filtre: "onerilen",
      sonRota: null,
      formAcik: false,
      tercihAcik: false,
      tumunuGoster: false,
      durum: "",
      son: [],
      zaman: null,
    },
    ag: null,
    stopLinesIndex: null,
    agVapur: false,
  });
}

export async function restorePreferences(store) {
  const [
    favorites, durak, sonYerler, savedPlaces,
    theme, appearance, mapStyle, proxyUrl, trafik, ispark, dolum, wifi, kartTipi, lang, ucretOzetiGizli, rotaTercih, sonRota,
  ] = await Promise.all([
    KV.getFavorites(),
    KV.get("durak"),
    KV.get("sonYerler"),
    KV.get("savedPlaces"),
    KV.get("theme"),
    KV.get("appearance"),
    KV.get("mapStyle"),
    KV.get("proxyUrl"),
    KV.get("trafik"),
    KV.get("ispark"),
    KV.get("dolum"),
    KV.get("wifi"),
    KV.get("kartTipi"),
    KV.get("lang"),
    KV.get("ucretOzetiGizli"),
    KV.get("rotaTercih"),
    KV.get("sonRota"),
  ]);

  if (lang === "tr" || lang === "en") setLang(lang);

  const patch = withStoredFavorites(store.get(), favorites);
  patch.favoriteFolders = favoriteFoldersFor(patch);
  if (durak && typeof durak === "object") patch.durak = durak;
  if (Array.isArray(sonYerler)) patch.rota = { ...store.get().rota, son: sonYerler };
  // Rota tercihleri ve son rota yalnız cihazda (sunucuya gitmez).
  patch.rotaTercih = tercihNormalize(rotaTercih);
  if (sonRota?.nereye?.ad) patch.rota = { ...(patch.rota || store.get().rota), sonRota };
  patch.rota = { ...(patch.rota || store.get().rota), filtre: tercihFiltresi(patch.rotaTercih) };
  if (savedPlaces && typeof savedPlaces === "object") patch.savedPlaces = savedPlaces;
  if (["light", "dark", "system"].includes(theme)) patch.theme = theme;
  // Tek sabit tasarım var: eski sürümlerde seçilmiş "b" teması artık uygulanmaz (yeni tasarıma geçer).
  patch.appearance = {
    theme: "a",
    onboarded: appearance?.onboarded === true,
  };
  if (mapStyle) patch.mapStyle = mapStyle;
  if (proxyUrl) patch.proxyUrl = proxyUrl;
  if (typeof dolum === "boolean") patch.dolum = dolum;
  if (typeof wifi === "boolean") patch.wifi = wifi;
  if (["tam", "ogrenci", "ogrenci30", "sosyal"].includes(kartTipi)) patch.kartTipi = kartTipi;
  // "yok": kullanıcı kart tipi seçimini kaldırdı (ücret tam tarifeyle, çipler basılı değil).
  else if (kartTipi === "yok") patch.kartTipi = null;
  if (typeof ucretOzetiGizli === "boolean") patch.ucretOzetiGizli = ucretOzetiGizli;
  store.set(patch);

  return { trafik: Boolean(trafik), ispark: Boolean(ispark) };
}

export function selectAppearance(store) {
  const appearance = { theme: "a", onboarded: true };
  store.set({ appearance });
  return KV.set("appearance", appearance);
}

function withStoredFavorites(state, stored) {
  return {
    favoriler: Array.isArray(stored.favoriler) ? stored.favoriler : state.favoriler,
    favoriDuraklar: Array.isArray(stored.favoriDuraklar) ? stored.favoriDuraklar : state.favoriDuraklar,
    favoriteFolders: Array.isArray(stored.favoriteFolders) ? stored.favoriteFolders : state.favoriteFolders,
  };
}

export async function saveFavoriteFolders(store, folders) {
  const validated = validateFavoriteFolders(folders, store.get());
  const saved = await KV.updateFavorites((stored) => {
    const current = withStoredFavorites(store.get(), stored);
    return { ...current, favoriteFolders: validateFavoriteFolders(validated, current) };
  });
  if (!saved) throw new FavoriteBackupError("storage-failed");
  store.set({ favoriteFolders: saved.favoriteFolders });
  return saved.favoriteFolders;
}

export function exportFavoriteBackup(store) {
  const state = store.get();
  return encodeFavoriteBackup({ ...state, favoriteFolders: favoriteFoldersFor(state) });
}

export async function importFavoriteBackup(store, json) {
  const incoming = decodeFavoriteBackup(json);
  const saved = await KV.updateFavorites((stored) => mergeFavorites(withStoredFavorites(store.get(), stored), incoming));
  if (!saved) throw new FavoriteBackupError("storage-failed");
  store.set(saved);
  return saved;
}
