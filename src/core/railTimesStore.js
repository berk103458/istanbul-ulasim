/**
 * Metro sefer saatlerinin cihazdaki kopyası. Metro İstanbul servisi yalnız önümüzdeki yaklaşık bir saati verir;
 * görülen saatler istasyon, yön ve gün tipine göre birleştirilir. İnternet yokken kalan saatler buradan okunur.
 * Ek istek atılmaz: yalnız kullanıcının baktığı istasyonlar birikir.
 */
import { KV } from "./storage.js";
import { Zaman } from "./time.js";

/** Tarife mevsimle değişir: bundan eski kayıt gösterilmez. */
export const SAKLAMA_MS = 30 * 864e5;
// Servisin verdiği pencere dışında boşluk olabilir: bu süreden uzak ilk sefer "sıradaki" diye gösterilmez.
export const BOSLUK_DK = 45;

const anahtar = (istId, yonId, gun) => `metro.saat.${istId}.${yonId}.${gun}`;

export async function saatleriSakla({ istId, yonId, hedef, saatler }, { kv = KV, now = new Date() } = {}) {
  if (!saatler?.length) return;
  const k = anahtar(istId, yonId, Zaman.gunTipi(now));
  const eski = await kv.get(k, SAKLAMA_MS).catch(() => null);
  // Yeni pencerenin kapsadığı aralıkta eski saatler atılır: değişen tarife iki kez görünmesin.
  const [ilk, son] = [Zaman.dk(saatler[0]), Zaman.dk(saatler.at(-1))];
  const kalan = (eski?.saatler || []).filter((s) => Zaman.dk(s) < ilk || Zaman.dk(s) > son);
  await kv.set(k, { hedef: hedef || eski?.hedef || "", saatler: [...new Set([...kalan, ...saatler])].sort(Zaman.siraKarsilastir) });
}

/** @returns {Promise<null|{hedef:string, saatler:string[], kayitli:true}>} şimdiden sonraki kayıtlı saatler */
export async function kayitliSaatler({ istId, yonId }, { kv = KV, now = new Date() } = {}) {
  const k = await kv.get(anahtar(istId, yonId, Zaman.gunTipi(now)), SAKLAMA_MS).catch(() => null);
  const simdi = Zaman.simdi(now);
  const saatler = (k?.saatler || []).filter((s) => Zaman.dk(s) >= simdi);
  if (!saatler.length || Zaman.dk(saatler[0]) - simdi > BOSLUK_DK) return null;
  return { hedef: k.hedef, saatler: saatler.slice(0, 20), kayitli: true };
}
