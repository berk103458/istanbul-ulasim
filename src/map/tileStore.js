/**
 * Harita parçalarını (OpenFreeMap vektör karoları, yazı tipleri) cihazda saklar: bakılan yerlerin haritası
 * internet yokken de açılır. Toplu indirme yapılmaz; yalnız ekranda görülen parçalar tutulur ve eskiler atılır.
 * Google altlığı saklanmaz (şartları izin vermez): depo yalnız OpenFreeMap adresine bakar.
 */
export const TILE_CACHE = "ulasim-harita-v1";
export const SCHEME = "kayitli";
const HOST = "https://tiles.openfreemap.org/";
const EN_COK = 1500;
const BUDAMA_ARALIGI = 100;

/** MapLibre isteğini depoya yönlendirir; başka adrese dokunmaz. */
export const depoIstegi = (url) => (String(url).startsWith(HOST) ? { url: `${SCHEME}://${String(url).slice("https://".length)}` } : undefined);

export function createTileStore({ depo = globalThis.caches, getir = (...a) => fetch(...a), enCok = EN_COK } = {}) {
  let yazilan = 0;
  const ac = async () => {
    try {
      return (await depo?.open(TILE_CACHE)) ?? null;
    } catch {
      return null; // gizli pencere ya da dolu disk: harita depo olmadan çalışır
    }
  };

  async function buda(c) {
    const anahtarlar = await c.keys();
    // Cache API ekleme sırasını korur: baştakiler en eski yazılanlardır.
    await Promise.all(anahtarlar.slice(0, Math.max(0, anahtarlar.length - enCok)).map((k) => c.delete(k)));
  }

  async function yaz(c, url, yanit) {
    try {
      await c.put(url, yanit);
      if (++yazilan % BUDAMA_ARALIGI === 0) await buda(c);
    } catch {
      // Yer yok: parça yine ekranda gösterilir.
    }
  }

  return {
    /** MapLibre protokol işleyicisi. Harita tanımı (TileJSON) önce ağdan, değişmeyen parçalar önce depodan gelir. */
    async yukle({ url, type }, denetim) {
      const gercek = url.replace(`${SCHEME}://`, "https://");
      const tanim = type === "json";
      const oku = async (r) => ({ data: tanim ? await r.json() : await r.arrayBuffer() });
      const c = await ac();
      const kayitli = async () => (c ? (await c.match(gercek)) ?? null : null);
      if (!tanim) {
        const k = await kayitli();
        if (k) return oku(k);
      }
      let hata;
      try {
        const r = await getir(gercek, { signal: denetim?.signal });
        if (r.ok) {
          if (c) void yaz(c, gercek, r.clone());
          return await oku(r);
        }
        hata = new Error(`AJAX ${r.status}: ${gercek}`);
        hata.status = r.status;
      } catch (e) {
        if (e?.name === "AbortError") throw e;
        hata = new Error(`${e?.message || "ağ hatası"}: ${gercek}`);
      }
      const k = tanim ? await kayitli() : null;
      if (k) return oku(k);
      throw hata;
    },

    /** Daha önce harita görülmüş mü: internet yokken altlık açılabilir. */
    async varMi(tanimAdresi) {
      const c = await ac();
      return Boolean(c && (await c.match(tanimAdresi).catch(() => null)));
    },
  };
}
